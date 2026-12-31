(() => {
  try {
    const theme = window.localStorage.getItem('xgif.theme.v1');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-xgif-theme', theme);
    }
  } catch {
    // Storage may be unavailable; the CSS browser-theme default still applies.
  }
})();
