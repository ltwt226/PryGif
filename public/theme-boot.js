(() => {
  try {
    const storage = window.localStorage;
    const theme = storage.getItem('xgif.theme.v1');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-xgif-theme', theme);
    }
    const palette = storage.getItem('xgif.palette.v1');
    if (palette === 'aubergine-neutral' || palette === 'legacy-slate') {
      document.documentElement.setAttribute('data-xgif-palette', palette);
    }
  } catch {
    // Storage may be unavailable; the CSS browser-theme defaults still apply.
  }
})();
