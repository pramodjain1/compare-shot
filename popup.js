const errorBox = document.querySelector("#error");
const slots = ["base", "target"];
let state = { base: null, target: null, job: null };

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

function renderSlot(slot) {
  const record = state[slot];
  const job = state.job && state.job.slot === slot ? state.job : null;
  const content = document.querySelector(`#${slot}-content`);
  const button = document.querySelector(`#capture-${slot}`);
  button.disabled = Boolean(job && job.status === "capturing");
  button.classList.toggle("recapture", Boolean(record));
  button.hidden = Boolean(job && job.status === "capturing");
  if (job && job.status === "capturing") {
    const percent = job.total ? Math.round(job.completed / job.total * 100) : 0;
    content.innerHTML = `<div class="progress-label"><span>Capturing ${job.completed}${job.total ? ` / ${job.total}` : ""}...</span><span>${percent}%</span></div><div class="progress-track"><div class="progress-bar" style="width:${percent}%"></div></div>`;
  } else if (record) {
    content.innerHTML = `<div class="done-row"><span class="check" aria-label="Complete">✓</span><div><div class="capture-url"></div><div class="capture-dimensions"></div>${record.truncated ? '<span class="capture-dimensions">Capture capped at 16,384 px</span>' : ""}</div></div>`;
    content.querySelector(".capture-url").textContent = record.url;
    content.querySelector(".capture-dimensions").textContent = `${record.width} × ${record.height} px`;
    button.textContent = `Recapture ${slot === "base" ? "Base" : "Target"}`;
  } else {
    content.textContent = "";
    button.textContent = `Capture ${slot === "base" ? "Base" : "Target"}`;
  }
}

function render() {
  for (const slot of slots) renderSlot(slot);
  const anyCaptured = slots.some(slot => state[slot]);
  document.querySelector("#reset").hidden = !anyCaptured && !(state.job && state.job.status === "capturing");
  document.querySelector("#compare").hidden = !(state.base && state.target);
  if (state.job && state.job.status === "error") showError(state.job.error || "Capture failed.");
}

async function loadState() {
  const response = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  if (!response || !response.ok) throw new Error(response && response.error || "Could not load saved captures.");
  state = response.state;
  render();
}

for (const slot of slots) {
  document.querySelector(`#capture-${slot}`).addEventListener("click", async event => {
    showError("");
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) throw new Error("No active browser tab was found.");
      const response = await chrome.runtime.sendMessage({
        type: "START_CAPTURE",
        slot,
        tabId: tab.id,
        windowId: tab.windowId,
        url: tab.url || "",
        title: tab.title || ""
      });
      if (!response || !response.ok) throw new Error(response && response.error || "Could not start capture.");
      state.job = { slot, status: "capturing", completed: 0, total: 0 };
      render();
    } catch (error) {
      showError(error.message);
    }
  });
}

document.querySelector("#reset").addEventListener("click", async () => {
  showError("");
  try {
    const response = await chrome.runtime.sendMessage({ type: "RESET" });
    if (!response || !response.ok) throw new Error(response && response.error || "Could not reset screenshots.");
    state = { base: null, target: null, job: null };
    render();
  } catch (error) {
    showError(error.message);
  }
});

document.querySelector("#compare").addEventListener("click", async () => {
  const response = await chrome.runtime.sendMessage({ type: "OPEN_COMPARE" });
  if (!response || !response.ok) showError(response && response.error || "Could not open the comparison.");
});

chrome.runtime.onMessage.addListener(message => {
  if (!message || !["CAPTURE_PROGRESS", "CAPTURE_COMPLETE", "CAPTURE_ERROR"].includes(message.type)) return;
  if (message.type === "CAPTURE_PROGRESS") {
    state.job = { ...state.job, slot: message.slot, status: "capturing", completed: message.completed, total: message.total };
  } else if (message.type === "CAPTURE_COMPLETE") {
    loadState().catch(error => showError(error.message));
    return;
  } else {
    state.job = { slot: message.slot, status: "error", error: message.error };
  }
  render();
});

loadState().catch(error => showError(error.message));
