(() => {
  try {
    const storage = window.localStorage;
    const theme = storage.getItem('prygif.theme.v1');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-prygif-theme', theme);
    }
    const storedPalette = storage.getItem('prygif.palette.v1');
    const palette =
      storedPalette === 'oled' ||
      storedPalette === 'legacy-slate' ||
      storedPalette === 'teal-slate'
        ? storedPalette
        : 'aubergine-neutral';
    document.documentElement.setAttribute('data-prygif-palette', palette);
  } catch {
    // Storage may be unavailable; the CSS browser-theme defaults still apply.
  }
})();
