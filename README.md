<p align="center">
  <img src="public/icon/128.png" width="96" height="96" alt="PryGif icon">
</p>

<h1 align="center">PryGif</h1>

<p align="center">Grab a video or GIF from an X post and turn it into a ready-to-share GIF — locally, in your browser.</p>

<p align="center">
  <img src="docs/screenshots/popup-light.png" width="380" alt="PryGif popup in light mode with the Light appearance toggle selected, showing a sample X post with a video summary, quality presets, and a Grab as GIF button">
  <img src="docs/screenshots/popup-dark.png" width="380" alt="PryGif popup in dark mode with the Dark appearance toggle selected, showing a sample X post with a video summary, quality presets, and a Grab as GIF button">
</p>

## Install

PryGif ships in two builds from the same version:

- **Brave / Chromium:** download `prygif-<version>.zip` and load it as an unpacked extension in **Brave desktop** or another Chromium-based browser (**version 123 or newer**).
- **Firefox:** download the signed `prygif-<version>-firefox.xpi` and install it in **Firefox desktop 128 or newer** on **Windows or Linux**.

Safari is not supported.

**[Download the latest release](https://github.com/ltwt226/PryGif/releases/latest)** · **[Installation guide](INSTALL.md)**

## How it works

1. Open a single X post with a video or GIF.
2. Click **PryGif** in the toolbar.
3. Pick the media (if there is more than one) and a quality preset, then click **Grab as GIF**.
4. The finished GIF is saved automatically to your Downloads folder as `prygif-YYYY-MM-DD_HH-MM-SS.gif`.

Clips longer than about 60 seconds show a warning and offer **Grab anyway**. Closing the popup does not stop a running job; the toolbar icon shows busy, done, and failed states.

## Features

- **Real GIFs from X videos and GIFs.** X "GIF" posts are really silent looping videos, and PryGif turns them — and regular videos — into true `.gif` files using the highest-quality source available.
- **Quality presets.** **Match source** keeps up to a 1080p short side at the source frame rate; **Balanced** caps the short side at 720 px and defaults to 15 fps; **Compact** caps it at 480 px and defaults to 12 fps. Presets only scale down and cap frame rate — they never upscale.
- **Settings.** The gear in the popup header opens Settings: choose the lossy compression level (15–30, default 30), set a frame-rate cap for each preset (Source or 30/24/20/15/12/10/8 fps), and **Restore defaults**. Changes apply to new grabs.
- **Appearance and themes.** Follow your browser's theme with **Browser**, or pin **Light** or **Dark**. Pick a theme in Settings: **Aubergine Neutral** (default), **OLED** (dark mode only), **Legacy Slate**, or **Teal Slate**.
- **Private by design.** Conversion runs entirely in your browser with FFmpeg.wasm and gifsicle.wasm in a hidden local document. Nothing is uploaded, and there are no accounts, analytics, tracking, or remote code.
- **Built for one job at a time.** PryGif converts one GIF at a time, warns before very long clips, and reports failures plainly instead of silently truncating.

## Privacy and permissions

PryGif works locally on your machine and sends no data to any server. It does not have a backend, does not collect analytics, and does not load remote code. It uses your existing logged-in X session in the browser; it does not bypass privacy settings or access restrictions.

| Permission | Why PryGif needs it |
|---|---|
| `storage` | Remembers your quality preset, conversion settings, and appearance/theme choices. |
| `downloads` | Saves the finished GIF to your Downloads folder. |
| `offscreen` | Chromium only. Runs the local FFmpeg.wasm and gifsicle.wasm conversion in a hidden document so it can finish after the popup closes. |
| Host access: `x.com`, `twitter.com` (and `www.` variants) | Lets the toolbar popup read the focused post's media information while you are on X. |
| Host access: `video.twimg.com`, `pbs.twimg.com` | Downloads the selected video/GIF's source media for local conversion. |

The Firefox build requests `storage`, `downloads`, and the X host permissions above; Firefox has no `offscreen` permission, and PryGif runs the same conversion in a hidden local document inside the extension.

PryGif only activates from the toolbar popup on individual post pages — it does not inject buttons or controls into X.

## Contributing

Building from source or looking for design docs? See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, checks, release packaging, and the documentation index.

## License

PryGif's own code is released under the [MIT License](LICENSE). Bundled third-party components include GPL-2.0-or-later (FFmpeg core) and GPL-2.0 (gifsicle), along with MIT-licensed wrappers and React; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the full texts in [`licenses/`](licenses).
