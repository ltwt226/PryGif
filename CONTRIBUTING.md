# Contributing to PryGif

This page covers local development, checks, release packaging, and the project documentation index.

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
