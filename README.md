<p align="center">
  <img src="public/icon/128.png" width="96" height="96" alt="PryGif icon">
</p>

<h1 align="center">PryGif</h1>

<p align="center">Grab a video or GIF from an X post and turn it into a ready-to-share GIF — locally, in your browser.</p>

## Install

PryGif is distributed as a zip you load as an unpacked extension in **Brave desktop** or another Chromium-based browser (version 123 or newer). It does not run in Firefox or Safari.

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
- **Appearance and themes.** Follow Brave with **Browser**, or pin **Light** or **Dark**. Pick a theme in Settings: **Aubergine Neutral** (default), **OLED** (dark mode only), **Legacy Slate**, or **Teal Slate**.
- **Private by design.** Conversion runs entirely in your browser with FFmpeg.wasm and gifsicle.wasm in an offscreen document. Nothing is uploaded, and there are no accounts, analytics, tracking, or remote code.
- **Built for one job at a time.** PryGif converts one GIF at a time, warns before very long clips, and reports failures plainly instead of silently truncating.

## Privacy and permissions

PryGif works locally on your machine and sends no data to any server. It does not have a backend, does not collect analytics, and does not load remote code. It uses your existing logged-in X session in the browser; it does not bypass privacy settings or access restrictions.

| Permission | Why PryGif needs it |
|---|---|
| `storage` | Remembers your quality preset, conversion settings, and appearance/theme choices. |
| `downloads` | Saves the finished GIF to your Downloads folder. |
| `offscreen` | Runs the local FFmpeg.wasm and gifsicle.wasm conversion in a hidden document so it can finish after the popup closes. |
| Host access: `x.com`, `twitter.com` (and `www.` variants) | Lets the toolbar popup read the focused post's media information while you are on X. |
| Host access: `video.twimg.com`, `pbs.twimg.com` | Downloads the selected video/GIF's source media for local conversion. |

PryGif only activates from the toolbar popup on individual post pages — it does not inject buttons or controls into X.

## Development

Requires **Node.js 22 or newer** and npm. The extension targets Chromium 123+ (Brave on Windows is the primary target).

```bash
npm install
npm run dev              # WXT dev server for the extension
npm run compile          # TypeScript check
npm test                 # Vitest unit tests
npm run build            # production build -> .output/chrome-mv3
npm run verify:manifest  # verify production manifest, permissions, CSP, icons, and runtime files
npm run package          # build + verify + release/prygif-<version>.zip
npm run fixtures:e2e     # cache the E2E sample video (one-time download)
npm run test:e2e         # E2E build + Playwright against installed Brave
```

- In PowerShell, if `npm` is blocked by the execution policy, use `npm.cmd` instead.
- `npm run test:e2e` leaves an E2E variant in `.output/chrome-mv3` (it adds localhost host access and a test bridge page). Run `npm run build && npm run verify:manifest` afterwards so the production build is what remains. E2E uses the installed Brave at its default Windows path; set `BRAVE_PATH` to override it.
- `npm run package` writes the friend-facing zip to `release/prygif-<version>.zip`, including the extension files, install guide, and license notices.
- See [`docs/agent.md`](docs/agent.md) for the engineering handbook, architecture contracts, and test details.

## Docs

- [Installation guide](INSTALL.md)
- [Product brief](docs/product-brief.md)
- [Decisions](docs/decisions.md)
- [Agent handbook](docs/agent.md)
- [Theme catalog](docs/themes.md)
- [Design specs](docs/superpowers/specs) and [implementation plans](docs/superpowers/plans)

## License

PryGif's own code is released under the [MIT License](LICENSE). Bundled third-party components include GPL-2.0-or-later (FFmpeg core) and GPL-2.0 (gifsicle), along with MIT-licensed wrappers and React; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the full texts in [`licenses/`](licenses).
