(() => {
  if (globalThis.__compareShotInstalled) return;
  globalThis.__compareShotInstalled = true;

  let captureState;

  function getPageMetrics() {
    const root = document.documentElement;
    const body = document.body;
    const pageWidth = Math.max(root.scrollWidth, root.clientWidth, body ? body.scrollWidth : 0);
    const height = Math.max(root.scrollHeight, root.clientHeight, body ? body.scrollHeight : 0);
    const pixelWidth = Math.ceil(pageWidth * devicePixelRatio);
    return {
      width: Math.max(1, Math.min(16384, pixelWidth)),
      widthCapped: pixelWidth > 16384,
      height: Math.max(1, Math.ceil(height * devicePixelRatio)),
      viewportWidth: Math.max(1, Math.ceil(window.innerWidth * devicePixelRatio)),
      viewportHeight: Math.max(1, Math.ceil(window.innerHeight * devicePixelRatio)),
      devicePixelRatio
    };
  }

  function restorePage() {
    if (!captureState) return;
    window.scrollTo(captureState.scrollX, captureState.scrollY);
    document.documentElement.style.scrollBehavior = captureState.scrollBehavior;
    if (document.body) document.body.style.scrollBehavior = captureState.bodyScrollBehavior;
    for (const item of captureState.hidden) item.element.style.visibility = item.visibility;
    captureState = null;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type || !message.type.startsWith("CAPTURE_")) return false;
    try {
      if (message.type === "CAPTURE_PREPARE") {
        restorePage();
        const metrics = getPageMetrics();
        captureState = {
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          scrollBehavior: document.documentElement.style.scrollBehavior,
          bodyScrollBehavior: document.body ? document.body.style.scrollBehavior : "",
          hidden: [],
          fixedElementsHidden: false
        };
        document.documentElement.style.scrollBehavior = "auto";
        if (document.body) document.body.style.scrollBehavior = "auto";
        const maxHeight = 16384;
        const height = Math.min(metrics.height, maxHeight);
        const step = Math.max(1, metrics.viewportHeight);
        const lastScroll = Math.max(0, height - step);
        const positions = [];
        for (let y = 0; y < lastScroll; y += step) positions.push(y);
        if (!positions.length || positions[positions.length - 1] !== lastScroll) positions.push(lastScroll);
        sendResponse({
          ok: true,
          metrics: { ...metrics, height, truncated: metrics.height > maxHeight || metrics.widthCapped },
          positions
        });
        return false;
      }
      if (message.type === "CAPTURE_SCROLL") {
        if (!captureState) throw new Error("The page capture is no longer active.");
        if (message.index > 0 && !captureState.fixedElementsHidden) {
          for (const element of document.querySelectorAll("*")) {
            const position = getComputedStyle(element).position;
            if ((position === "fixed" || position === "sticky") && element.style.visibility !== "hidden") {
              captureState.hidden.push({ element, visibility: element.style.visibility });
              element.style.visibility = "hidden";
            }
          }
          captureState.fixedElementsHidden = true;
        }
        window.scrollTo(0, message.y / devicePixelRatio);
        setTimeout(() => sendResponse({ ok: true }), 150);
        return true;
      }
      if (message.type === "CAPTURE_FINISH") {
        restorePage();
        sendResponse({ ok: true });
        return false;
      }
    } catch (error) {
      restorePage();
      sendResponse({ ok: false, error: error.message });
      return false;
    }
    return false;
  });
})();
