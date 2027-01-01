# PryGif Public Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish PryGif v0.5.0 as a public GitHub repository with a rewritten README, a friend-facing install guide, required third-party license notices, and a repeatable release zip attached to the first GitHub release.

**Architecture:** Documentation and release packaging only — no extension behavior changes. `package.json` becomes version 0.5.0 and gains a `package` script that runs the production build, `verify:manifest`, and a new `scripts/package-release.mjs` using `fflate` to zip `.output/chrome-mv3` plus repository docs/license files. After a verified PR merge, the repo is made public and `v0.5.0` is published via the GitHub REST API.

**Tech Stack:** Node 22+ ESM, npm, fflate 0.8.x (dev-only zip), WXT production build, GitHub REST API.

**Spec:** `docs/superpowers/specs/2027-01-01-public-release-design.md`

## Global Constraints

- Version must be **0.5.0** in `package.json`, `package-lock.json`, the built manifest/popup, zip filename `release/prygif-0.5.0.zip`, tag `v0.5.0`, and release title `PryGif v0.5.0`.
- No product behavior, manifest, permission, or CSP changes.
- Production build is `.output/chrome-mv3`; it must not contain `bridge.html`, `bridge.js`, `127.0.0.1` host permission, or `__PRYGIF_E2E__`.
- Every release zip must contain `manifest.json` at the archive root, all `.output/chrome-mv3` files, `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, and the four `licenses/*.txt` files.
- Do not commit `.output/`, `release/`, or any license/notice omissions.
- README and release notes must not claim the full manual smoke checklist is complete.
- Use the stored HTTPS git credential for GitHub API/upload calls; never print or echo the token. `gh` is not installed.
- Work stays on branch `docs/public-release` until the PR is merged to `main`.

## Review Focus

- **Zip is not directly loadable:** `manifest.json` must be at the zip root and the archive must contain no E2E artifacts; verified by the package script's assertions and an `unzipSync` inspection step.
- **Compliance files accidentally omitted:** missing `LICENSE`, `THIRD_PARTY_NOTICES.md`, or any `licenses/*.txt` in repo or zip; package script must fail closed on missing/empty files, and inspection checks all paths.
- **Stale version:** package/lock/manifest/zip/tag/release drift from 0.5.0; Task 1 and package script assert version equality.
- **Broken friend links or wrong UI wording:** README/INSTALL/release links must resolve after publication, and step labels must match the actual popup (`Load unpacked`, `Grab as GIF`, `Grab anyway`, `Saved to Downloads`, `Show in folder`); anonymous URL checks run after publishing.
- **Build-state leak:** running E2E after packaging would replace the production build; final packaging runs `npm run build` before verifying and leaves `.output/chrome-mv3` production.

---

### Task 1: Bump version to 0.5.0

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Produces: package version `0.5.0`, which Task 4's package script reads for `release/prygif-0.5.0.zip` and Task 6 uses for tag/release.

- [ ] **Step 1: Bump with npm (no tag or commit)**

Run in `C:\Dev\PryGif` with Node on PATH:

```powershell
npm.cmd version minor --no-git-tag-version
```

Expected: `package.json` and the root entries of `package-lock.json` show `0.5.0`.

- [ ] **Step 2: Verify compile, unit tests, production build, and manifest**

```powershell
npm.cmd run compile
npm.cmd test
npm.cmd run build
npm.cmd run verify:manifest
```

Expected: compile exits 0, Vitest reports 25 files / 546 tests passed, build succeeds, and `verify:manifest` prints `manifest OK`.

- [ ] **Step 3: Confirm built manifest version**

```powershell
(Get-Content .output\chrome-mv3\manifest.json -Raw | ConvertFrom-Json).version
```

Expected: `0.5.0`.

- [ ] **Step 4: Commit**

```powershell
git add package.json package-lock.json
git commit -m "chore: bump version to 0.5.0"
```

---

### Task 2: Add project license and third-party notices

**Files:**
- Create: `LICENSE`
- Create: `THIRD_PARTY_NOTICES.md`
- Create: `licenses/GPL-2.0.txt`
- Create: `licenses/MIT-ffmpeg-wasm.txt`
- Create: `licenses/MIT-gifsicle-wasm-browser.txt`
- Create: `licenses/MIT-react.txt`

**Interfaces:**
- Produces: the six files Task 4 copies into the release zip and README/Task 5 link to.

- [ ] **Step 1: Create the license files**

Run from repo root:

```powershell
New-Item -ItemType Directory -Force licenses | Out-Null
Invoke-WebRequest -UseBasicParsing 'https://www.gnu.org/licenses/old-licenses/gpl-2.0.txt' -OutFile 'licenses\GPL-2.0.txt'
Copy-Item 'node_modules\@ffmpeg\ffmpeg\LICENSE' 'licenses\MIT-ffmpeg-wasm.txt'
Copy-Item 'node_modules\gifsicle-wasm-browser\LICENSE' 'licenses\MIT-gifsicle-wasm-browser.txt'
Copy-Item 'node_modules\react\LICENSE' 'licenses\MIT-react.txt'
```

Create `LICENSE` with the standard MIT text:

```text
MIT License

Copyright (c) 2027 PryGif contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- [ ] **Step 2: Write `THIRD_PARTY_NOTICES.md`**

It must list, at minimum:

| Component | Version | License | Where in the build | Source |
|---|---|---|---|---|
| `@ffmpeg/core` (FFmpeg core and loader) | 0.13.0 | GPL-2.0-or-later (FFmpeg); loader/glue MIT | `ffmpeg/ffmpeg-core.js`, `ffmpeg/ffmpeg-core.wasm` | https://github.com/ffmpegwasm/ffmpeg.wasm , https://ffmpeg.org/ |
| `@ffmpeg/ffmpeg` | 0.13.0 | MIT (Jerome Wu) | `ffmpeg/worker.js`, `ffmpeg/const.js`, `ffmpeg/utils.js`, `ffmpeg/errors.js` | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `@ffmpeg/util` | 0.13.0 | MIT (Jerome Wu) | bundled JS chunks | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `gifsicle-wasm-browser` | 1.5.19 | MIT (renzhezhilu) | `gifsicle-worker.js` | https://github.com/renzhezhilu/gifsicle-wasm-browser |
| gifsicle (bundled in the wrapper) | bundled | GPL-2.0 (Eddie Kohler and contributors) | `gifsicle-worker.js` | https://github.com/kohler/gifsicle |
| React, React DOM, scheduler | 19.3.1 / 0.28.0 | MIT (Meta Platforms, Inc. and affiliates) | popup chunks | https://github.com/react/react |

Add a short note that PryGif's own code is MIT-licensed under `LICENSE`, full third-party license texts are in `licenses/`, the corresponding source for the GPL components is available at the linked upstream repositories (and PryGif's source is this repository), and build-time dev dependencies are not redistributed. Do not claim the notices are legal advice.

- [ ] **Step 3: Verify license texts**

```powershell
Get-ChildItem LICENSE, THIRD_PARTY_NOTICES.md, licenses\*.txt | Select-Object Name, Length
Get-Content licenses\GPL-2.0.txt -TotalCount 2
Get-Content licenses\MIT-react.txt -TotalCount 3
```

Expected: all six files exist and are non-empty; GPL text starts with `GNU GENERAL PUBLIC LICENSE` / `Version 2, June 1991`; MIT-react starts with `MIT License` / `Copyright (c) Meta Platforms, Inc. and affiliates.`

- [ ] **Step 4: Commit**

```powershell
git add LICENSE THIRD_PARTY_NOTICES.md licenses
git commit -m "docs: add license and third-party notices"
```

---

### Task 3: Rewrite README and add INSTALL.md

**Files:**
- Modify: `README.md` (full replacement)
- Create: `INSTALL.md`

**Interfaces:**
- Consumes: `INSTALL.md` will be linked from README and bundled by Task 4; README links to `LICENSE` and `THIRD_PARTY_NOTICES.md` from Task 2.

- [ ] **Step 1: Write `INSTALL.md`**

Use these sections and facts (version-agnostic; refer to `prygif-<version>.zip`):

- Title `# Install PryGif`, link to `https://github.com/ltwt226/PryGif/releases/latest`.
- **Requirements:** Brave desktop (Windows target) or another Chromium-based browser, version 123+; Node/npm not needed to install; not for Firefox/Safari.
- **Install:**
  1. Download `prygif-<version>.zip` from the latest release.
  2. Extract it into a permanent folder (for example `Documents\PryGif`); keep it there and confirm `manifest.json` is directly in that folder.
  3. Open `brave://extensions` (or `chrome://extensions` / `edge://extensions`) and turn on **Developer mode**.
  4. Click **Load unpacked** and select the extracted folder (not the zip).
  5. Pin PryGif to the toolbar and refresh any already-open X tabs.
- **Grab a GIF:** open a single X post with a video/GIF, click the PryGif toolbar icon, pick the media and a preset (`Match source`, `Balanced`, `Compact`), click **Grab as GIF** (clips over ~60 s warn and offer **Grab anyway**), and find the saved file in Downloads; the popup shows `Saved to Downloads` and **Show in folder**.
- **Updating:** download the new release zip, extract it into the **same folder** (replace old files), click **Reload** on PryGif's extension card, and refresh X tabs. Keeping the same folder path preserves settings; no automatic updates.
- **Uninstall:** click **Remove** on the extension card and delete the folder.
- **Troubleshooting:** include accurate entries for:
  - `Manifest file is missing or unreadable` → wrong folder selected; choose the folder that directly contains `manifest.json`.
  - Browser warns about developer-mode extensions → expected for an unpacked build; keep Developer mode on.
  - Popup says `Open a focused X post first.` → open an individual post page, not the feed/profile/search.
  - `No video or GIF found in this post.` / `PryGif couldn't read this post yet...` → make sure the post/media has loaded, then reopen the popup; reload the post if it still fails; protected/age-restricted posts need a session that can already view/play them.
  - `Could not convert this video. Try a smaller preset or try again.` → try `Compact` or retry.
  - Only one grab runs at a time; wait for the current GIF or click **Cancel** in the popup.

- [ ] **Step 2: Replace `README.md`**

Structure (concise landing page; remove the long version/status history):

1. Centered icon (`public/icon/128.png`, ~96 px) and `# PryGif`, plus one-line description: grabs a video or GIF from an X post and turns it into a ready-to-share GIF locally in your browser.
2. **Install** — prominent link to `INSTALL.md` and `https://github.com/ltwt226/PryGif/releases/latest`; one line on Brave desktop / Chromium 123+ and unpacked zip distribution; note not Firefox/Safari.
3. **How it works** — 4 numbered steps matching the real UI.
4. **Features** — concise bullets:
   - X videos and X "GIF" posts (silent looping videos) become real `.gif` files, using the highest-quality available source.
   - Three presets: Match source (≤1080p short side, source fps), Balanced (≤720p, 15 fps default), Compact (≤480p, 12 fps default).
   - Settings gear: lossy compression 15–30 (default 30), per-preset FPS caps (Source or 30/24/20/15/12/10/8 fps), Restore defaults.
   - Appearance Browser/Light/Dark; palettes Aubergine Neutral (default), OLED (dark only), Legacy Slate, Teal Slate.
   - Local-only conversion with FFmpeg.wasm + gifsicle.wasm in an offscreen document; popup can close while job continues; one job at a time; toolbar badge shows busy/done/failed.
   - Long clips (>60 s) warn but still allow **Grab anyway**; finished GIF auto-saves to Downloads as `prygif-YYYY-MM-DD_HH-MM-SS.gif`.
5. **Privacy and permissions** — nothing uploaded, no accounts/analytics/remote code; uses existing X login and does not bypass access restrictions; explain `storage`, `downloads`, `offscreen` and host permissions (`x.com`, `twitter.com`, `video.twimg.com`, `pbs.twimg.com`).
6. **Development** — Node.js 22+ and npm; commands:
   `npm install`, `npm run dev`, `npm run compile`, `npm test`, `npm run build`, `npm run verify:manifest`, `npm run package`, `npm run fixtures:e2e`, `npm run test:e2e`. Note PowerShell users may need `npm.cmd`; note E2E leaves an E2E build so rerun `npm run build && npm run verify:manifest`; link `docs/agent.md` for the handbook.
7. **Docs** — `INSTALL.md`, `docs/product-brief.md`, `docs/decisions.md`, `docs/agent.md`, `docs/themes.md`.
8. **License** — PryGif code MIT (`LICENSE`); bundled third-party components include GPL-2.0-or-later (FFmpeg core) and GPL-2.0 (gifsicle); see `THIRD_PARTY_NOTICES.md`; license texts in `licenses/`.

Do not hardcode `0.5.0` in README/INSTALL (use “latest release”); release-specific notes carry the version.

- [ ] **Step 3: Verify links and headings**

```powershell
Select-String -Path README.md,INSTALL.md -Pattern 'INSTALL\.md|releases/latest|THIRD_PARTY_NOTICES\.md|licenses/' | Select-Object Path,LineNumber,Line
git diff --check
```

Expected: relative file links (`INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`) exist at the repo root, release URLs are absolute, and `git diff --check` reports no whitespace errors.

- [ ] **Step 4: Commit**

```powershell
git add README.md INSTALL.md
git commit -m "docs: rewrite README and add install guide"
```

---

### Task 4: Add release packaging script and `npm run package`

**Files:**
- Modify: `package.json` (add `package` script and `fflate` devDependency)
- Modify: `package-lock.json`
- Modify: `.gitignore` (add `release/`)
- Create: `scripts/package-release.mjs`

**Interfaces:**
- Consumes: built `.output/chrome-mv3` from `npm run build`, verified by `npm run verify:manifest`; repo docs/licenses from Tasks 2–3; package version `0.5.0` from Task 1.
- Produces: `release/prygif-<version>.zip` printed with size and SHA-256; Task 6 uploads this file.

- [ ] **Step 1: Install fflate and add the npm script**

```powershell
npm.cmd install --save-dev fflate@^0.8.4
```

In `package.json` add:

```json
"package": "npm run build && npm run verify:manifest && node scripts/package-release.mjs"
```

In `.gitignore` add `release/` under build output.

- [ ] **Step 2: Implement `scripts/package-release.mjs`**

Behavior (Node ESM, run from repo root):

- Resolve `root` from `import.meta.url`, `buildDir = .output/chrome-mv3`, `releaseDir = release`.
- Read `version` from `package.json`.
- Recursively collect every file under `buildDir` into a `zipSync` object keyed by POSIX relative paths; include zero-byte files (valid) but fail if `buildDir` or `manifest.json` is missing.
- Parse `manifest.json` and fail unless `manifest.version === version`.
- Fail if `bridge.html` or `bridge.js` exists in `buildDir`, or if `host_permissions` contains `127.0.0.1` (defense in depth alongside `verify:manifest`).
- Append repo-root files `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/GPL-2.0.txt`, `licenses/MIT-ffmpeg-wasm.txt`, `licenses/MIT-gifsicle-wasm-browser.txt`, `licenses/MIT-react.txt`; fail if any is missing or empty, or if a path collides with a build file.
- Create `release/` if needed; write `release/prygif-${version}.zip` using `zipSync(entries, { level: 6, mtime: new Date('2027-01-01T00:00:00Z') })`.
- Print the zip path, byte size, and lowercase hex SHA-256. Exit non-zero on any validation error with a clear message.

- [ ] **Step 3: Run the packaging command**

```powershell
npm.cmd run package
```

Expected: prints `manifest OK`, creates `release/prygif-0.5.0.zip`, exits 0. `.output/chrome-mv3/manifest.json` remains the production build at version `0.5.0`.

- [ ] **Step 4: Inspect the archive**

Run a Node ESM check (for example with `node --input-type=module -e`) using `unzipSync` from `fflate` and `readFileSync` to assert:

- zip path `release/prygif-0.5.0.zip` exists;
- entries include `manifest.json` at root, `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/GPL-2.0.txt`, `licenses/MIT-ffmpeg-wasm.txt`, `licenses/MIT-gifsicle-wasm-browser.txt`, `licenses/MIT-react.txt`;
- entries do not include `bridge.html`, `bridge.js`, or `__PRYGIF_E2E__` in any `.js`/`.html` file;
- parsed `manifest.json` has `version === '0.5.0'` and no host permission containing `127.0.0.1`.

Record the printed SHA-256 and file size for the final summary.

- [ ] **Step 5: Commit**

```powershell
git add package.json package-lock.json .gitignore scripts/package-release.mjs
git commit -m "build: add reproducible release packaging"
```

---

### Task 5: Update project docs, handbook, and decision log

**Files:**
- Modify: `AGENTS.md`
- Modify: `docs/agent.md`
- Modify: `docs/decisions.md`

**Interfaces:**
- Produces: project docs consistent with public repo, version 0.5.0, new package command, and completed license notices.

- [ ] **Step 1: Update `AGENTS.md`**

- Set current version to `0.5.0`; mention first public release `v0.5.0` and MIT license + third-party notices + `npm run package`.
- Add `scripts/package-release.mjs` to layout; add `release/` to gitignored list; add `npm.cmd run package` to commands.
- Update Docs list: `README.md` (public landing page + quick dev commands), `INSTALL.md`, `THIRD_PARTY_NOTICES.md`, `licenses/`, design/plan for this release.
- Replace private-repo/licensing guardrail language with: repo is public; keep `THIRD_PARTY_NOTICES.md`, `licenses/`, and release zip contents accurate when dependencies change; manual smoke checklist remains a caveat.

- [ ] **Step 2: Update `docs/agent.md`**

- Update project state/version and command list (`npm run package`, zip output, notices files).
- Replace the “Licensing before any public distribution” / private-remote statements (§8, §9 item 7, next-up public-sharing prep) with the current state: repo public, MIT project license, GPL/MIT notices in repo and release zip, source links in notices; keep the note that a future store listing needs review and manual smoke edges are not fully hand-verified.
- Update docs index / any stale 0.4.9-unreleased references relevant to version/current state. Do not touch unrelated architecture sections.

- [ ] **Step 3: Add decision log entry**

At the top of `docs/decisions.md`, add `## 2027-01-01: Public repository, MIT license, and v0.5.0 release` covering: repo moves private → public; version 0.4.9 → 0.5.0 for first public release; own code MIT (`Copyright (c) 2027 PryGif contributors`); third-party notices and `licenses/` included in repo + zip; `npm run package` produces `release/prygif-0.5.0.zip`; release is unpacked/download-only (no store/auto-update); manual smoke caveat remains.

- [ ] **Step 4: Check for stale contradictions**

```powershell
git grep -n -E "Do not (publish|make it public)|remote is private|licensing.*prerequisite|Current version: 0\.4\.9" -- AGENTS.md docs README.md
git diff --check
```

Expected: no contradictory “keep private” / “0.4.9 current” statements; only intentional historical references (e.g., old decisions entries) remain. `git diff --check` passes.

- [ ] **Step 5: Commit**

```powershell
git add AGENTS.md docs/agent.md docs/decisions.md
git commit -m "docs: record public release and packaging workflow"
```

---

### Task 6: Final verification, PR merge, publish v0.5.0, verify anonymously

**Files:** none committed (operational); uses `release/prygif-0.5.0.zip`.

**Interfaces:**
- Consumes: all commits on `docs/public-release`, `release/prygif-0.5.0.zip` from Task 4, stored git credential.

- [ ] **Step 1: Final branch verification**

```powershell
npm.cmd run compile
npm.cmd test
npm.cmd run package
git status --short --branch
```

Expected: compile and all unit tests pass; package prints `manifest OK` and builds `release/prygif-0.5.0.zip`; working tree clean (release ignored). Confirm the zip SHA-256 printed here matches the later uploaded asset.

- [ ] **Step 2: Push branch and open PR via GitHub REST API**

```powershell
git push -u origin docs/public-release
```

Using the token from `git credential fill` (never print it), `POST https://api.github.com/repos/ltwt226/PryGif/pulls` with `head: "docs/public-release"`, `base: "main"`, title `"docs: public release, install guide, and v0.5.0 packaging"`, and a body summarizing README/INSTALL, MIT/third-party notices, version bump, packaging command, and checks run. Record the PR number and URL.

- [ ] **Step 3: Merge the PR**

Check the PR is mergeable with no failing checks, then `PUT https://api.github.com/repos/ltwt226/PryGif/pulls/<number>/merge` with `merge_method: "merge"`. Confirm `main` contains the commits:

```powershell
git switch main
git pull --ff-only origin main
git log --oneline -6
```

- [ ] **Step 4: Rebuild package from merged `main` and make repo public**

```powershell
npm.cmd run package
```

Confirm `release/prygif-0.5.0.zip` exists and note its SHA-256. Then `PATCH https://api.github.com/repos/ltwt226/PryGif` with `{ "private": false }`. Verify unauthenticated:

```powershell
Invoke-RestMethod -Headers @{ 'User-Agent' = 'opencode' } 'https://api.github.com/repos/ltwt226/PryGif' | Select-Object full_name,private,visibility,license
```

Expected: HTTP 200, `private: False`, `visibility: public`, license detected as MIT (if not yet populated, check the repo contents `LICENSE` directly).

- [ ] **Step 5: Tag and create the release with asset**

```powershell
git tag -a v0.5.0 -m "PryGif v0.5.0"
git push origin v0.5.0
```

Create a draft release via `POST .../releases` with `tag_name: "v0.5.0"`, `name: "PryGif v0.5.0"`, `draft: true`, and the release body below. Upload `release/prygif-0.5.0.zip` via `POST https://uploads.github.com/repos/ltwt226/PryGif/releases/<id>/assets?name=prygif-0.5.0.zip` (`Content-Type: application/zip`). Verify the draft asset's name/size, then publish with `PATCH .../releases/<id>` `{ "draft": false }`.

Release body:

```markdown
PryGif turns a video or GIF from an X post into a ready-to-share GIF, locally in your browser. This is the first public release.

## Highlights

- Save a video or X GIF from a focused X post as a real `.gif`, using the highest-quality source available.
- Conversion runs locally with FFmpeg.wasm and gifsicle.wasm — nothing is uploaded, and PryGif uses your existing X session with no separate login.
- Quality presets (Match source, Balanced, Compact), per-preset frame-rate caps, and a lossy-compression slider in Settings.
- Browser/Light/Dark appearance with four palettes: Aubergine Neutral (default), OLED (dark only), Legacy Slate, and Teal Slate.
- GIFs save automatically to Downloads as `prygif-YYYY-MM-DD_HH-MM-SS.gif`; closing the popup does not stop a running job.

## Install

Requires Brave desktop or another Chromium-based browser, version 123 or newer. Not for Firefox or Safari.

1. Download `prygif-0.5.0.zip` from the Assets section below.
2. Extract it into a permanent folder (for example `Documents\PryGif`) and make sure `manifest.json` is directly inside that folder.
3. Open `brave://extensions` (or `chrome://extensions`), enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
4. Refresh open X tabs and click PryGif in the toolbar on a single post.

Full steps, updates, and troubleshooting: [INSTALL.md](https://github.com/ltwt226/PryGif/blob/main/INSTALL.md).

This is an unpacked build, so it does not update automatically. To update, extract the new zip into the same folder and click **Reload** on the extension card.

## Notes

- Built for Brave on Windows; other Chromium-based desktop browsers should work.
- PryGif's own code is MIT-licensed. Bundled FFmpeg core and gifsicle components are GPL-2.0; see [THIRD_PARTY_NOTICES.md](https://github.com/ltwt226/PryGif/blob/main/THIRD_PARTY_NOTICES.md). Notices are included in the zip.
- The full manual smoke checklist has not been completed for every edge case; automated checks cover the build and primary flows.
```

- [ ] **Step 6: Verify anonymously (no auth headers)**

- `GET https://api.github.com/repos/ltwt226/PryGif/releases/latest` → `tag_name == "v0.5.0"`, `name == "PryGif v0.5.0"`, asset `prygif-0.5.0.zip` with expected size.
- Download `browser_download_url` without auth to a temp file; compare its SHA-256 to the local `release/prygif-0.5.0.zip`.
- Confirm unauthenticated HTTP 200 for the release page, `README.md`, `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, and each `licenses/*.txt` raw URL.
- Report the release URL, asset size/SHA-256, PR URL, and confirmation that the repo is public.
