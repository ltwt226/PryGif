# Third-party notices

PryGif is distributed with the third-party components below. PryGif's own
source code is licensed under the MIT License in [`LICENSE`](LICENSE).

Full license texts are in [`licenses/`](licenses/) and are included in each
release zip. Build-time-only tools (such as WXT, TypeScript, Vite, and the
test libraries) are not part of the distributed extension.

| Component | Version | License | Where it appears in the build | Source |
|---|---|---|---|---|
| `@ffmpeg/core` (FFmpeg WebAssembly core) | 0.13.0 | GPL-2.0-or-later | `ffmpeg/ffmpeg-core.js`, `ffmpeg/ffmpeg-core.wasm` | https://github.com/ffmpegwasm/ffmpeg.wasm , https://ffmpeg.org/ |
| `@ffmpeg/ffmpeg` | 0.13.0 | MIT (Copyright (c) 2019 Jerome Wu) | `ffmpeg/worker.js`, `ffmpeg/const.js`, `ffmpeg/utils.js`, `ffmpeg/errors.js` | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `@ffmpeg/util` | 0.13.0 | MIT (Copyright (c) 2019 Jerome Wu) | bundled popup/offscreen JavaScript | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `gifsicle-wasm-browser` | 1.5.19 | MIT (Copyright (c) 2021 renzhezhilu) | `gifsicle-worker.js` | https://github.com/renzhezhilu/gifsicle-wasm-browser |
| gifsicle (bundled inside `gifsicle-wasm-browser`) | bundled | GPL-2.0 (gifsicle by Eddie Kohler and contributors) | `gifsicle-worker.js` | https://github.com/kohler/gifsicle |
| React, React DOM, scheduler | 19.3.1 / 0.28.0 | MIT (Copyright (c) Meta Platforms, Inc. and affiliates) | bundled popup JavaScript | https://github.com/react/react |

## License texts

- `licenses/GPL-2.0.txt` — GNU General Public License, version 2 (applies to
  `@ffmpeg/core` and gifsicle; `@ffmpeg/core` is licensed GPL-2.0-or-later).
- `licenses/MIT-ffmpeg-wasm.txt` — MIT license for the FFmpeg.wasm wrapper
  packages (`@ffmpeg/ffmpeg`, `@ffmpeg/util`, and FFmpeg.wasm loader/glue).
- `licenses/MIT-gifsicle-wasm-browser.txt` — MIT license for
  `gifsicle-wasm-browser`.
- `licenses/MIT-react.txt` — MIT license for React, React DOM, and scheduler.

## Source availability

PryGif's source code is available at https://github.com/ltwt226/PryGif. The
GPL components are bundled from unmodified upstream packages pinned in
`package.json` and `package-lock.json` and copied into the build by
`scripts/prepare-assets.mjs`:

- `@ffmpeg/core` 0.13.0 — https://github.com/ffmpegwasm/ffmpeg.wasm (which
  builds on FFmpeg, https://ffmpeg.org/).
- `gifsicle-wasm-browser` 1.5.19, including its bundled gifsicle —
  https://github.com/renzhezhilu/gifsicle-wasm-browser and
  https://github.com/kohler/gifsicle.

For questions about obtaining the corresponding source, open an issue at
https://github.com/ltwt226/PryGif/issues.
