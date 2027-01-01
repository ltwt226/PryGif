# PryGif public release, README, and install guide — design

**Date:** 2027-01-01
**Status:** Approved (2027-01-01); version set to 0.5.0 at approval
**Scope:** Make PryGif distributable to friends from a public GitHub repository, with a rewritten README, a separate install guide, third-party license notices, a repeatable release zip, a minor version bump to 0.5.0, and the first GitHub release (v0.5.0). No product behavior changes.

## Why

PryGif currently lives in a private GitHub repository with zero releases and a README that is mostly a chronological status log. Sharing it means sending an unpacked build manually with no reliable instructions. The project is now ready to become public and publish its first release; the previous work is committed at `9cda361` (v0.4.9), and the first public release is versioned 0.5.0.

## Goals

- A public-facing `README.md` that explains what PryGif is, leads with install, and keeps developer details compact.
- A friend-facing `INSTALL.md` with step-by-step loading, updating, uninstalling, and troubleshooting.
- A project license (MIT) plus required third-party notices for the bundled GPL/MIT components, included in both the repository and the release zip.
- A repeatable packaging command that builds, verifies, and writes the friend-facing zip.
- Repo made public, tag and GitHub release `v0.5.0` published, with `prygif-0.5.0.zip` attached and downloadable without authentication.

## Non-goals

- No Chrome Web Store, Edge Add-ons, or Firefox distribution.
- No auto-update mechanism, signing key, or CI/release workflow.
- No product behavior, manifest, permission, or version bump changes.
- No claims that the full manual smoke checklist is complete.

## Constraints

- Repo remote `ltwt226/PryGif` is currently private, has no license, and has no releases.
- Version 0.4.9 is already committed; bump it once to 0.5.0 for the first public release (`package.json`, lockfile, rebuilt manifest/popup). No other version changes.
- `verify-manifest.mjs` must stay the source of truth for production build contents.
- Release assets on a private repo require authentication, so the repo must be public before the release link works for friends.
- The project workflow requires a feature branch, PR, and merge once checks pass.

## Approaches considered

1. **Split README + INSTALL, packaging script, public release (chosen).** Keeps the README readable, gives friends one step-by-step page, and makes the zip repeatable for future versions. Costs a small packaging script and a `fflate` devDependency.
2. **Split docs, manual zip/release.** Same docs but no script; simpler today, but every future release repeats manual zipping and is easier to get wrong.
3. **Everything in README.** Fewer files, but recreates the current bloat and gives friends no single focused install page.

## Design

### Repository files

- **`README.md`** (replaced): icon and title, one-line description, prominent Install section linking `INSTALL.md` and the latest release. Then: How it works (4 steps), Features, Privacy and permissions, Development (compact command block + package command), Docs, License. The 50-line version history/status block is removed; release notes carry version highlights.
- **`INSTALL.md`** (new, repo root): Requirements (Brave desktop or Chromium 123+; not Firefox/Safari; no Node needed), download and extract, load unpacked in `brave://extensions`/`chrome://extensions`/`edge://extensions`, first grab, updating while keeping the same folder, uninstall, and troubleshooting (wrong folder, developer-mode warning, unsupported page, no media, conversion failure, one-job-at-a-time).
- **`LICENSE`** (new): MIT License, `Copyright (c) 2027 PryGif contributors`. Covers PryGif's own code only; bundled third-party components keep their licenses.
- **`THIRD_PARTY_NOTICES.md`** (new): inventory of distributed third-party components and licenses, with source links:
  - `@ffmpeg/core` 0.13.0 — GPL-2.0-or-later (FFmpeg core; `ffmpeg-core.js`, `ffmpeg-core.wasm`)
  - `@ffmpeg/ffmpeg` and `@ffmpeg/util` 0.13.0 — MIT (Jerome Wu)
  - `gifsicle-wasm-browser` 1.5.19 — MIT wrapper (renzhezhilu); bundled gifsicle — GPL-2.0 (Eddie Kohler / gifsicle)
  - React, React DOM, scheduler — MIT (Meta Platforms, Inc. and affiliates)
  - Build-time-only tooling is not redistributed, with a note that dev dependencies are excluded.
- **`licenses/`** (new): verbatim license texts shipped with the release: GPL-2.0, MIT for FFmpeg wrappers, MIT for gifsicle-wasm-browser, MIT for React.
- **`scripts/package-release.mjs`** (new): reads `package.json` version; requires a verified production build in `.output/chrome-mv3`; zips extension files at the archive root plus `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `licenses/`; writes `release/prygif-<version>.zip`; prints file size and SHA-256; asserts `manifest.json` and notice files are present. Uses `fflate` (`zipSync`) as a devDependency.
- **`package.json` / `package-lock.json`**: bump version 0.4.9 → 0.5.0; add `"package": "npm run build && npm run verify:manifest && node scripts/package-release.mjs"` and `fflate` in devDependencies.
- **`.gitignore`**: add `release/`.
- **`AGENTS.md` / `docs/agent.md` / `docs/decisions.md`**: record the public-release decision, new commands/files, and update the docs index/status so future work does not treat the repo as private-only. Remove the stale "private repo" guardrail and licensing-prerequisite note, replacing them with the completed notice/packaging state and the remaining manual-smoke caveat.

### Release zip layout

```
manifest.json
background.js
popup.html
...all .output/chrome-mv3 files...
INSTALL.md
LICENSE
THIRD_PARTY_NOTICES.md
licenses/GPL-2.0.txt
licenses/MIT-ffmpeg-wasm.txt
licenses/MIT-gifsicle-wasm-browser.txt
licenses/MIT-react.txt
```

Extra markdown/license files do not affect loading the unpacked extension. Extracting the zip into a folder gives friends one directory to select in "Load unpacked", while the license texts travel with the build.

### GitHub release

- Feature branch → PR → merge to `main` after local verification.
- Switch `ltwt226/PryGif` to public only after the notices and final docs are on `main`.
- Tag `v0.5.0`; release title `PryGif v0.5.0`; attach `release/prygif-0.5.0.zip`; release notes summarize first-release highlights, install link, requirements, manual-update model, and license notice. Use GitHub REST API via the existing stored git credential, since `gh` is not installed.
- Verify the release page, asset download, archive structure, and manifest by unauthenticated requests (or a fresh request with no auth header).

### Verification

- `npm run compile`
- `npm test`
- `npm run package` (runs production build + `verify:manifest` + script)
- Inspect the produced zip: `manifest.json` at root, expected docs/licenses present, no E2E artifacts or `127.0.0.1` permission, version `0.5.0` matches `package.json`.
- Since this changes only docs/packaging scripts, existing E2E suite is optional; run if anything touches extension sources. `package` must leave `.output/chrome-mv3` as the production build.
- After public release: download asset from GitHub without auth, check size/hash matches local zip, and confirm the release/README/INSTALL links resolve on github.com.

## Open items / calls

- **Manual smoke caveat:** the project notes say the full real logged-in Brave checklist is not completed. README/release notes will describe the supported browser without claiming full manual verification.
- **Legal review:** notices are a practical compliance step, not legal advice; a future store listing or commercial distribution would still merit review.
- **PR/CI:** no GitHub Actions exist, so checks are run locally before opening/merging the PR.
