import { clearState, getState, putRecord } from "./lib/db.js";
import { stitchFrames } from "./lib/stitch.js";

const CAPTURE_INTERVAL_MS = 600;
let activeCapture;
let activeCaptureTask;

function notify(message) {
  chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function dataUrlToBlob(dataUrl) {
  const [header, encoded] = dataUrl.split(",");
  const mime = header.match(/:(.*?);/)[1];
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mime });
}

async function tabMessage(tabId, message) {
  const response = await chrome.tabs.sendMessage(tabId, message);
  if (!response || !response.ok) throw new Error(response && response.error || "The page did not respond to the capture request.");
  return response;
}

function isRestricted(url) {
  if (!url || /^(chrome|edge|about|devtools|chrome-extension):/i.test(url) ||
      /^(https?:\/\/)?(chromewebstore\.google\.com|chrome\.google\.com\/webstore)(\/|$)/i.test(url) ||
      url.startsWith("file:")) return true;
  try {
    const parsed = new URL(url);
    return !["http:", "https:"].includes(parsed.protocol) || /\.pdf$/i.test(parsed.pathname);
  } catch {
    return true;
  }
}

async function runCapture({ slot, tabId, windowId, url, title }, token) {
  const recordId = slot;
  await putRecord({ id: "capture-job", slot, status: "capturing", completed: 0, total: 0, url, startedAt: Date.now() });
  notify({ type: "CAPTURE_PROGRESS", slot, completed: 0, total: 0 });

  if (isRestricted(url)) {
    throw new Error("This page cannot be captured. Open a regular website instead; Chrome pages, the Web Store, PDFs, and local files are restricted.");
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  } catch (error) {
    throw new Error(`This page could not be accessed for capture. Chrome pages, PDF viewers, local files, and the Chrome Web Store are restricted. ${error.message}`);
  }
  const prepared = await tabMessage(tabId, { type: "CAPTURE_PREPARE" });
  const metrics = prepared.metrics;
  const positions = prepared.positions;
  if (!positions.length) throw new Error("The page has no capturable content.");
  const frames = [];
  let finished = false;
  try {
    await putRecord({ id: "capture-job", slot, status: "capturing", completed: 0, total: positions.length, url, startedAt: Date.now() });
    for (let index = 0; index < positions.length; index += 1) {
      if (activeCapture !== token) throw new Error("Capture was cancelled.");
      if (index > 0) await sleep(CAPTURE_INTERVAL_MS);
      const y = positions[index];
      await tabMessage(tabId, { type: "CAPTURE_SCROLL", y, index });
      const activeTabs = await chrome.tabs.query({ active: true, windowId });
      if (!activeTabs.some(tab => tab.id === tabId)) {
        throw new Error("Keep the captured page active until the capture finishes.");
      }
      const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
      if (activeCapture !== token) throw new Error("Capture was cancelled.");
      frames.push({ y, blob: dataUrlToBlob(dataUrl) });
      const progress = { id: "capture-job", slot, status: "capturing", completed: index + 1, total: positions.length, url, startedAt: Date.now() };
      await putRecord(progress);
      notify({ type: "CAPTURE_PROGRESS", slot, completed: index + 1, total: positions.length });
    }

    const blob = await stitchFrames(frames, metrics.width, metrics.height);
    if (activeCapture !== token) throw new Error("Capture was cancelled.");
    const record = {
      id: recordId,
      status: "complete",
      blob,
      url,
      title: title || url,
      width: metrics.width,
      height: metrics.height,
      devicePixelRatio: metrics.devicePixelRatio,
      capturedAt: new Date().toISOString(),
      truncated: metrics.truncated
    };
    await putRecord(record);
    await putRecord({ id: "capture-job", slot, status: "complete", completed: positions.length, total: positions.length });
    finished = true;
    notify({ type: "CAPTURE_COMPLETE", slot });
  } finally {
    for (const frame of frames) frame.blob = null;
    try {
      await tabMessage(tabId, { type: "CAPTURE_FINISH" });
    } catch (error) {
      console.warn("Could not restore page scroll state:", error.message);
    }
    if (!finished && activeCapture === token) {
      const error = "Capture did not complete.";
      await putRecord({ id: "capture-job", slot, status: "error", error });
    }
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;
  if (message.type === "GET_STATE") {
    getState().then(async state => {
      if (state.job && state.job.status === "capturing" && !activeCapture) {
        state.job = { ...state.job, status: "error", error: "Capture was interrupted. Start the capture again." };
        await putRecord({ id: "capture-job", ...state.job });
      }
      sendResponse({ ok: true, state });
    }).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message.type === "START_CAPTURE") {
    if (activeCapture) {
      sendResponse({ ok: false, error: "A capture is already in progress." });
      return false;
    }
    const token = {};
    activeCapture = token;
    sendResponse({ ok: true });
    activeCaptureTask = runCapture(message, token).catch(async error => {
      if (activeCapture !== token) return;
      try {
        await putRecord({ id: "capture-job", slot: message.slot, status: "error", error: error.message });
      } catch (storageError) {
        notify({ type: "CAPTURE_ERROR", slot: message.slot, error: `${error.message} Capture status could not be saved: ${storageError.message}` });
        return;
      }
      notify({ type: "CAPTURE_ERROR", slot: message.slot, error: error.message });
    }).finally(() => {
      if (activeCapture === token) activeCapture = null;
      if (activeCaptureTask) activeCaptureTask = null;
    });
    return false;
  }
  if (message.type === "RESET") {
    activeCapture = null;
    const pendingCapture = activeCaptureTask;
    const cleared = pendingCapture
      ? pendingCapture.catch(error => console.error("Capture cleanup failed before reset:", error)).then(clearState)
      : clearState();
    cleared.then(() => sendResponse({ ok: true }), error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message.type === "OPEN_COMPARE") {
    chrome.tabs.create({ url: chrome.runtime.getURL("compare.html") })
      .then(() => sendResponse({ ok: true }), error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  return false;
});
