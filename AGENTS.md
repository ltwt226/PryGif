# XGif agent notes

## Project state

- Planning stage only. This repo currently holds documentation and no source code.
- Delivery shape and implementation stack are chosen and validated by the feasibility spike: a pure Brave extension with local, in-browser conversion (TypeScript + WXT + React; FFmpeg.wasm + gifsicle.wasm in an offscreen document, two-pass palette, gifsicle `-O2 --lossy=30`). The design is approved and the implementation plan is written at `docs/superpowers/plans/2026-12-31-xgif-implementation.md`; implementation has not started. No product code exists yet, and build, test, lint, and release commands are not set up. Once scaffolding lands, add the real layout and commands to this file and delete this note.

## What we're building

- Working title **XGif**: grab a video or GIF from an X post while scrolling in Brave, and get a shareable GIF.
- Trigger: the Brave toolbar icon on a focused post page on `x.com` or `twitter.com` (with or without `www.`, e.g. `https://x.com/<user>/status/<id>`). A popup confirms the grab; no buttons are injected into X, and it does not activate on the feed, profiles, search, or other non-post views.
- Scope assumes the user is logged in to X in Brave: XGif uses the active page/session with no login flow or stored credentials. Age-restricted, follower-only/protected, and logged-in-only posts work only when that session can view and play them; no bypassing restrictions. No playable media → popup says so.
- Videos download at the highest available quality and are converted to GIFs using mature local engines (working choice: FFmpeg, gifsicle/lossygif, with gifski as an option), compiled to WebAssembly.
- X "GIF" posts (served as silent looping videos) also produce true `.gif` files; the original looping video is not returned.
- If the focused post itself has multiple videos/GIFs, the popup lists only those items and the user picks one; one item per grab. Photos, replies, and quoted posts are ignored.
- Every finished GIF gets one light automatic optimization pass at lossy compression level 15–30. The earlier ~8 MB size cap is deferred for now.
- Popup quality presets: Match source (default; source frame rate, resolution ceiling 1080p), Balanced (shorter side ≤720 px, ≤15 fps), Compact (shorter side ≤480 px, ≤15 fps). Presets scale down only; the popup remembers the last preset. No pre-conversion size estimate.
- Saving: the finished GIF auto-saves to Brave's Downloads folder, GIF only, named `xgif-YYYY-MM-DD_HH-MM-SS.gif` in local 24-hour time. No sidecar files.
- Feedback: popup shows Converting → Optimizing → Saved to Downloads (filename, actual size, Show in folder), staying open until closed. Closing the popup does not cancel the job; the toolbar icon shows busy/done/failed. No system notifications in v1.
- Long videos: over roughly 60 s (tunable threshold), the popup shows the duration and warns, but still allows “Grab anyway.” No silent truncation or hard cap in v1; conversion failures are reported plainly.
- One grab at a time in v1; no queue, batch, or keyboard shortcut. While busy, another post's popup says XGif is still working on the previous GIF. Model each grab as its own job with stable identity and state so a queue can be added later without redesigning conversion or tracking.
- Target: Brave on the user's desktop (Windows), on X in the browser.
- Read `docs/product-brief.md` before proposing an approach. It lists what the user asked for and what is still open.

## Guardrails

- The delivery shape is recorded in `docs/decisions.md`: a pure Brave extension with local, in-browser conversion for v1. Do not quietly add a required local helper, desktop app, or remote service; changing the shape needs a new decision.
- Keep the trigger scoped to the toolbar popup on focused post pages. Do not inject controls into X or extend activation to the feed, profiles, search, or other views without a new decision.
- The implementation stack is recorded in `docs/decisions.md` (TypeScript + WXT + React; FFmpeg.wasm + gifsicle.wasm, two-pass palette, gifsicle `-O2 --lossy=30`). The feasibility spike validated it; do not swap it without a new decision.
- Spikes are throwaway and stay outside the repo until the design is approved; keeping spike code or scaffolding is a new request that goes through design approval.
- Keep the product zero-config by default: one obvious action per post, no site hopping, no manual uploads.
- When a download offers quality options, the highest quality wins.
- Every finished GIF gets one automatic light optimization pass at lossy compression level 15–30. Do not chase the old ~8 MB cap or add repeated recompression unless a new decision says to.
- Respect the 1080p ceiling ("shorter side ≤1080 px") and the three-preset model. Do not add extra presets, custom quality fields, upscaling, or pre-conversion size estimates without a new decision.
- Keep saving automatic to Downloads with the `xgif-YYYY-MM-DD_HH-MM-SS.gif` filename and no extra files; changing that needs a new decision.
- Keep feedback in the popup and toolbar icon, with jobs surviving popup close. Do not add system notifications or fake progress percentages without a new decision.
- Never silently truncate long videos or impose a hard duration cap; warn and let the user proceed unless a new decision changes that.
- Do not add queue, batch, or keyboard-shortcut behavior in v1 without a new decision, but keep job tracking queue-friendly so adding one later does not require a redesign.
- The third-party sites in the brief are the workflow being replaced, not an implementation. If a remote service is ever considered as an implementation detail, raise it as an explicit decision.
- Scope boundaries: X posts on `x.com`/`twitter.com` only; not a general-purpose downloader, not a media library or manager, no paid APIs or hosted backend.
- Anything not written in the product brief or decision log is an assumption: state it as one instead of treating it as settled.

## Docs

- `README.md`: human overview and docs index.
- `docs/product-brief.md`: problem, current manual workflow, known requirements, open questions.
- `docs/superpowers/specs/2026-12-31-xgif-design.md`: the approved technical design.
- `docs/superpowers/plans/2026-12-31-xgif-implementation.md`: the task-by-task implementation plan for v1.
- `docs/decisions.md`: decision log. Add an entry whenever a real choice gets made.
