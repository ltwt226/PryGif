# Contributing to PryGif

This page covers local development, checks, release packaging, and the project documentation index.

## Development

Requires **Node.js 22 or newer** and npm. The extension targets Chromium 123+ (Brave on Windows is the primary target) and Firefox 128+ desktop (Windows and Linux) from the same source and version.

```bash
npm install
npm run dev                      # WXT dev server for the Chromium extension
npm run compile                  # TypeScript check
npm test                         # Vitest unit tests
npm run build                    # production Chromium build -> .output/chrome-mv3
npm run build:firefox            # production Firefox MV2 build -> .output/firefox-mv2
npm run verify:manifest          # verify Chromium manifest, permissions, CSP, icons, and runtime files
npm run verify:manifest:firefox  # verify Firefox manifest, permissions, CSP, icons, and runtime files
npm run package                  # Chromium build + verify + release/prygif-<version>.zip
npm run package:firefox          # Firefox build + verify + release/prygif-<version>-firefox.zip
npm run package:all              # package both browsers
npm run fixtures:e2e             # cache the E2E sample video (one-time download)
npm run test:e2e                 # E2E build + Playwright against installed Brave
```

- In PowerShell, if `npm` is blocked by the execution policy, use `npm.cmd` instead.
- `npm run test:e2e` leaves an E2E variant in `.output/chrome-mv3` (it adds localhost host access and a test bridge page). Run `npm run build && npm run verify:manifest` afterwards so the production build is what remains. E2E uses the installed Brave at its default Windows path; set `BRAVE_PATH` to override it.
- To try the Firefox build locally, run `npm run build:firefox`, then open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and choose `.output/firefox-mv2/manifest.json`. Temporary add-ons last until Firefox closes. There is no automated Firefox E2E suite yet; use the manual smoke checklist in [`docs/agent.md`](docs/agent.md#7-testing-builds-and-environment).
- `npm run package` writes the friend-facing Chromium zip to `release/prygif-<version>.zip`; `npm run package:firefox` writes the Firefox submission package to `release/prygif-<version>-firefox.zip`. Both include the extension files, install guide, and license notices.
- Ubuntu CI runs `npm run compile`, `npm test`, and `npm run package:all`, which covers the Linux build/package path for both browsers without a VM.
- Keep both production builds in `.output/` when finishing a change: `.output/chrome-mv3` and `.output/firefox-mv2`. Never leave the E2E variant in `.output/chrome-mv3`.
- See [`docs/agent.md`](docs/agent.md) for the engineering handbook, architecture contracts, and test details.

## Release packaging

`npm run package:all` builds and verifies both targets and writes two release archives (both gitignored, both with the extension files at the archive root):

- `release/prygif-<version>.zip` — Brave/Chromium unpacked extension zip.
- `release/prygif-<version>-firefox.zip` — Firefox MV2 submission package for AMO, including the same `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `licenses/*.txt`.

Each script fails on version drift, E2E artifacts or `127.0.0.1` host access, and missing/empty/colliding docs, and prints the archive size and SHA-256.

### Firefox signing (manual, unlisted AMO)

The Mozilla-signed `prygif-<version>-firefox.xpi` is produced by AMO, not by this repository. Signing is a manual release step:

1. Create a free [Add-ons for Firefox (AMO)](https://addons.mozilla.org/developers/) account (the add-on ID is `prygif@ltwt226.github.io`). API credentials are only needed for CLI signing, not for the manual web upload below; keep any credentials out of the repository and CI — never commit them.
2. From the release commit, create the source archive:

   ```bash
   git archive --format=zip --prefix=prygif-<version>-source/ -o release/prygif-<version>-firefox-source.zip HEAD
   ```

   Build instructions for AMO reviewers: `npm ci && npm run build:firefox`.
3. On AMO, submit `release/prygif-<version>-firefox.zip` as a new version of the add-on on the **unlisted** channel, uploading the source archive with it.
4. Once Mozilla has signed it, download `prygif-<version>-firefox.xpi` and attach it to the GitHub release alongside `release/prygif-<version>.zip`.

If AMO rejects the bundled docs in the upload, submit an extension-only zip and publish the docs alongside the release. There is no `update_url`/auto-update in the Firefox manifest; users update manually by installing the next signed `.xpi`.

## Docs

- [Installation guide](INSTALL.md)
- [Product brief](docs/product-brief.md)
- [Decisions](docs/decisions.md)
- [Agent handbook](docs/agent.md)
- [Theme catalog](docs/themes.md)
- [Design specs](docs/superpowers/specs) and [implementation plans](docs/superpowers/plans)
