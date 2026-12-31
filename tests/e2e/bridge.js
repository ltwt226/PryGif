// E2E-only bridge copied into the extension build by scripts/prepare-e2e-build.mjs.
// It gives Playwright tests a page with extension API access. Never shipped in
// production builds.
(() => {
  const messages = [];
  window.prygifBridge = {
    send: (message) => chrome.runtime.sendMessage(message),
    getState: async () => (await chrome.storage.local.get('prygif.state.v1'))['prygif.state.v1'],
    downloadsSearch: (query) => chrome.downloads.search(query),
    messages,
  };
  chrome.runtime.onMessage.addListener((message) => {
    messages.push(message);
    // Record only: no sendResponse, so notifications stay fire-and-forget.
  });
})();
