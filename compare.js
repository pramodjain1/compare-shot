import { getRecord } from "./lib/db.js";
import pixelmatch from "./vendor/pixelmatch.js";

const $ = selector => document.querySelector(selector);
const canvas = $("#base-canvas");
const targetCanvas = $("#target-canvas");
const diffCanvas = $("#diff-canvas");
const stage = $("#stage");
const regionLayer = $("#region-layer");
const sideViews = $("#side-views");
const stageScroll = $("#stage-scroll");
let images;
let comparison;
let mode = "side";
let splitPosition = 50;

function setCanvas(canvasElement, width, height, imageData) {
  canvasElement.width = width;
  canvasElement.height = height;
  canvasElement.style.width = `${width}px`;
  canvasElement.style.height = `${height}px`;
  canvasElement.getContext("2d").putImageData(imageData, 0, 0);
}

async function bitmapFor(record) {
  if (!record || !record.blob) throw new Error("A saved screenshot is missing. Capture both pages again.");
  return createImageBitmap(record.blob);
}

function canvasPixels(bitmap, width, height) {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const context = surface.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#e7e9ed";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  return { canvas: surface, data: context.getImageData(0, 0, width, height).data };
}

function createRegions(diff, width, height) {
  const cellSize = 24;
  const columns = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  const occupied = new Set();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (diff[offset] === 255 && diff[offset + 1] === 58 && diff[offset + 2] === 82) {
        occupied.add(Math.floor(y / cellSize) * columns + Math.floor(x / cellSize));
      }
    }
  }
  const unseen = new Set(occupied);
  const regions = [];
  while (unseen.size) {
    const first = unseen.values().next().value;
    unseen.delete(first);
    const pending = [first];
    let minX = columns, minY = rows, maxX = 0, maxY = 0;
    while (pending.length) {
      const cell = pending.pop();
      const cellX = cell % columns;
      const cellY = Math.floor(cell / columns);
      minX = Math.min(minX, cellX);
      minY = Math.min(minY, cellY);
      maxX = Math.max(maxX, cellX);
      maxY = Math.max(maxY, cellY);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const x = cellX + dx;
          const y = cellY + dy;
          if (x < 0 || y < 0 || x >= columns || y >= rows) continue;
          const neighbor = y * columns + x;
          if (unseen.delete(neighbor)) pending.push(neighbor);
        }
      }
    }
    regions.push({
      x: minX * cellSize,
      y: minY * cellSize,
      width: Math.min(width, (maxX + 1) * cellSize) - minX * cellSize,
      height: Math.min(height, (maxY + 1) * cellSize) - minY * cellSize
    });
  }
  return regions.sort((a, b) => a.y - b.y || a.x - b.x);
}

function drawRegionOutlines() {
  regionLayer.replaceChildren();
  if (!$("#show-regions").checked) return;
  for (const [index, region] of comparison.regions.entries()) {
    const outline = document.createElement("div");
    outline.className = "region-box";
    outline.style.left = `${region.x}px`;
    outline.style.top = `${region.y}px`;
    outline.style.width = `${region.width}px`;
    outline.style.height = `${region.height}px`;
    outline.setAttribute("aria-label", `Changed region ${index + 1}`);
    regionLayer.append(outline);
  }
}

function renderRegionList() {
  const list = $("#region-list");
  list.replaceChildren();
  $("#region-total").textContent = `(${comparison.regions.length})`;
  comparison.regions.slice(0, 250).forEach((region, index) => {
    const button = document.createElement("button");
    button.className = "region-item";
    button.type = "button";
    button.textContent = `#${index + 1} · ${region.width} × ${region.height} · y ${region.y}`;
    button.addEventListener("click", () => jumpToRegion(region));
    list.append(button);
  });
  if (!comparison.regions.length) {
    const message = document.createElement("span");
    message.className = "region-item";
    message.textContent = "No changed regions at this threshold";
    list.append(message);
  } else if (comparison.regions.length > 250) {
    const message = document.createElement("span");
    message.className = "region-item";
    message.textContent = `${comparison.regions.length - 250} additional regions not listed`;
    list.append(message);
  }
}

function jumpToRegion(region) {
  const activeCanvas = mode === "side"
    ? sideViews.querySelector(".side-view-scroll canvas")
    : canvas;
  const scale = activeCanvas ? parseFloat(activeCanvas.style.width) / comparison.width : 1;
  if (mode === "side") {
    document.querySelectorAll(".side-view-scroll").forEach(view => {
      view.scrollTo({
        top: Math.max(0, region.y * scale - 100),
        left: Math.max(0, region.x * scale - 100),
        behavior: "smooth"
      });
    });
  } else {
    stageScroll.scrollTo({
      top: Math.max(0, region.y * scale - 100),
      left: Math.max(0, region.x * scale - 100),
      behavior: "smooth"
    });
  }
}

function renderSideViews() {
  sideViews.replaceChildren();
  const columnCount = getComputedStyle(sideViews).gridTemplateColumns.trim().split(/\s+/).length;
  const panelWidth = (sideViews.clientWidth - (columnCount - 1) * 10) / columnCount;
  const scale = $("#fit-to-screen").checked ? Math.min(1, Math.max(1, panelWidth - 2) / comparison.width) : 1;
  const panels = [
    ["Base", images.base],
    ["Target", images.target],
    ["Diff", diffCanvas]
  ];
  for (const [title, source] of panels) {
    const panel = document.createElement("section");
    panel.className = "side-panel";
    const heading = document.createElement("h2");
    heading.className = "side-title";
    heading.textContent = title;
    const size = document.createElement("span");
    size.textContent = `${comparison.width} × ${comparison.height}`;
    heading.append(size);
    const scroll = document.createElement("div");
    scroll.className = "side-view-scroll";
    const wrapper = document.createElement("div");
    wrapper.style.position = "relative";
    const view = document.createElement("canvas");
    view.width = comparison.width;
    view.height = comparison.height;
    view.style.width = `${comparison.width * scale}px`;
    view.style.height = `${comparison.height * scale}px`;
    view.getContext("2d").drawImage(source, 0, 0);
    wrapper.append(view);
    wrapper.style.width = `${comparison.width * scale}px`;
    wrapper.style.height = `${comparison.height * scale}px`;
    if (title === "Diff" && $("#show-regions").checked) {
      for (const region of comparison.regions) {
        const outline = document.createElement("div");
        outline.className = "region-box";
        outline.style.left = `${region.x * scale}px`;
        outline.style.top = `${region.y * scale}px`;
        outline.style.width = `${region.width * scale}px`;
        outline.style.height = `${region.height * scale}px`;
        wrapper.append(outline);
      }
    }
    scroll.append(wrapper);
    panel.append(heading, scroll);
    sideViews.append(panel);
  }
  const views = [...sideViews.querySelectorAll(".side-view-scroll")];
  let synchronizing = false;
  views.forEach(source => source.addEventListener("scroll", () => {
    if (synchronizing) return;
    synchronizing = true;
    for (const view of views) {
      if (view !== source) {
        view.scrollTop = source.scrollTop;
        view.scrollLeft = source.scrollLeft;
      }
    }
    synchronizing = false;
  }));
}

function applyMode() {
  document.querySelectorAll(".mode").forEach(button => button.classList.toggle("active", button.dataset.mode === mode));
  const side = mode === "side";
  sideViews.hidden = !side;
  stageScroll.hidden = side;
  $("#settings").hidden = mode !== "overlay";
  $("#split-settings").hidden = mode !== "split";
  canvas.style.visibility = "visible";
  targetCanvas.style.visibility = mode === "split" ? "visible" : "hidden";
  diffCanvas.style.visibility = mode === "overlay" && $("#highlight").checked ? "visible" : "hidden";
  targetCanvas.style.opacity = mode === "split" ? String(Number($("#opacity").value) / 100) : "1";
  targetCanvas.style.clipPath = mode === "split" ? `inset(0 ${100 - splitPosition}% 0 0)` : "none";
  $("#split-handle").hidden = mode !== "split";
  $("#split-handle").style.left = `${splitPosition}%`;
  applyScale();
  if (side) renderSideViews();
}

function applyScale() {
  if (!comparison) return;
  let scale = 1;
  if ($("#fit-to-screen").checked) {
    if (mode === "side" && !sideViews.hidden) {
      const columns = getComputedStyle(sideViews).gridTemplateColumns.trim().split(/\s+/).length;
      const panelWidth = (sideViews.clientWidth - (columns - 1) * 10) / columns;
      scale = Math.min(1, Math.max(1, panelWidth - 2) / comparison.width);
    } else {
      scale = Math.min(1, Math.max(1, stageScroll.clientWidth - 2) / comparison.width);
    }
  }
  const width = comparison.width * scale;
  const height = comparison.height * scale;
  for (const imageCanvas of [canvas, targetCanvas, diffCanvas]) {
    imageCanvas.style.width = `${width}px`;
    imageCanvas.style.height = `${height}px`;
  }
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  regionLayer.style.width = `${comparison.width}px`;
  regionLayer.style.height = `${comparison.height}px`;
  regionLayer.style.transform = `scale(${scale})`;
  regionLayer.style.transformOrigin = "top left";
}

async function updateDiff() {
  if (!images) return;
  $("#threshold-value").textContent = Number($("#threshold").value).toFixed(2);
  const width = Math.max(images.base.width, images.target.width);
  const height = Math.max(images.base.height, images.target.height);
  const base = canvasPixels(images.base, width, height);
  const target = canvasPixels(images.target, width, height);
  const result = new Uint8ClampedArray(width * height * 4);
  pixelmatch(base.data, target.data, result, width, height, {
    threshold: Number($("#threshold").value),
    includeAA: !$("#ignore-aa").checked,
    diffColor: [255, 58, 82]
  });
  const baseWidth = images.base.width, baseHeight = images.base.height;
  const targetWidth = images.target.width, targetHeight = images.target.height;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((x >= baseWidth || y >= baseHeight) !== (x >= targetWidth || y >= targetHeight)) {
        const index = (y * width + x) * 4;
        result[index] = 255;
        result[index + 1] = 58;
        result[index + 2] = 82;
        result[index + 3] = 255;
      }
    }
  }
  let changed = 0;
  for (let index = 0; index < result.length; index += 4) {
    if (result[index] === 255 && result[index + 1] === 58 && result[index + 2] === 82) changed += 1;
  }
  setCanvas(canvas, width, height, base.canvas.getContext("2d").getImageData(0, 0, width, height));
  setCanvas(targetCanvas, width, height, target.canvas.getContext("2d").getImageData(0, 0, width, height));
  setCanvas(diffCanvas, width, height, new ImageData(result, width, height));
  comparison = { width, height, changed, pixels: width * height, regions: createRegions(result, width, height), diff: result };
  $("#diff-percent").textContent = `${((comparison.changed / comparison.pixels) * 100).toFixed(2)}%`;
  $("#region-count").textContent = comparison.regions.length.toLocaleString();
  applyScale();
  drawRegionOutlines();
  renderRegionList();
  if (mode === "side" && !sideViews.hidden) renderSideViews();
}

function syncHeader(record, name) {
  $(`#${name}-url`).textContent = record.url;
  $(`#${name}-size`).textContent = `${record.width} × ${record.height} px · ${new Date(record.capturedAt).toLocaleString()}`;
}

async function loadComparison() {
  try {
    const [base, target] = await Promise.all([getRecord("base"), getRecord("target")]);
    if (!base || !target || base.status !== "complete" || target.status !== "complete") {
      $("#empty-state").hidden = false;
      return;
    }
    $("#compare-app").hidden = false;
    syncHeader(base, "base");
    syncHeader(target, "target");
    if (base.truncated || target.truncated) {
      $("#warning").hidden = false;
      $("#warning").textContent = "One or both captures reached the safe canvas limit; the screenshot is capped.";
    }
    images = { base: await bitmapFor(base), target: await bitmapFor(target) };
    await updateDiff();
    applyMode();
  } catch (error) {
    $("#empty-state").hidden = false;
    $("#empty-state h1").textContent = "Could not load comparison";
    $("#empty-state p").textContent = error.message;
  }
}

document.querySelectorAll(".mode").forEach(button => button.addEventListener("click", () => {
  mode = button.dataset.mode;
  applyMode();
}));
$("#threshold").addEventListener("input", updateDiff);
$("#ignore-aa").addEventListener("change", updateDiff);
$("#highlight").addEventListener("change", applyMode);
$("#fit-to-screen").addEventListener("change", () => {
  applyScale();
  if (mode === "side") renderSideViews();
});
$("#show-regions").addEventListener("change", () => {
  drawRegionOutlines();
  if (mode === "side") renderSideViews();
});
$("#opacity").addEventListener("input", () => {
  $("#opacity-value").textContent = `${$("#opacity").value}%`;
  applyMode();
});
$("#split-position").addEventListener("input", () => {
  splitPosition = Number($("#split-position").value);
  $("#split-value").textContent = `${splitPosition}%`;
  applyMode();
});

const handle = $("#split-handle");
let dragging = false;
handle.addEventListener("pointerdown", event => {
  dragging = true;
  handle.setPointerCapture(event.pointerId);
});
handle.addEventListener("pointermove", event => {
  if (!dragging) return;
  const bounds = stage.getBoundingClientRect();
  splitPosition = Math.max(0, Math.min(100, (event.clientX - bounds.left) / bounds.width * 100));
  $("#split-position").value = String(splitPosition);
  $("#split-value").textContent = `${Math.round(splitPosition)}%`;
  applyMode();
});
handle.addEventListener("pointerup", () => { dragging = false; });
handle.addEventListener("keydown", event => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  splitPosition = Math.max(0, Math.min(100, splitPosition + (event.key === "ArrowRight" ? 2 : -2)));
  $("#split-position").value = String(splitPosition);
  $("#split-value").textContent = `${Math.round(splitPosition)}%`;
  applyMode();
});

$("#export").addEventListener("click", () => {
  diffCanvas.toBlob(blob => {
    if (!blob) {
      $("#warning").hidden = false;
      $("#warning").textContent = "The diff image could not be exported.";
      return;
    }
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = "compare-shot-diff.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
});

loadComparison();
window.addEventListener("resize", () => {
  applyScale();
  if (mode === "side" && !sideViews.hidden) renderSideViews();
});
