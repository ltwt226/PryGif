(() => {
  try {
    const storage = window.localStorage;
    const theme = storage.getItem('xgif.theme.v1');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-xgif-theme', theme);
    }
    const storedPalette = storage.getItem('xgif.palette.v1');
    const palette =
      storedPalette === 'oled' || storedPalette === 'legacy-slate'
        ? storedPalette
        : 'aubergine-neutral';
    document.documentElement.setAttribute('data-xgif-palette', palette);
  } catch {
    // Storage may be unavailable; the CSS browser-theme defaults still apply.
  }
})();
