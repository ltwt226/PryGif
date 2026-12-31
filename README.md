# XGif

> Working title. Easy to rename before anything ships.

A simple way to grab a video or GIF from an X post while browsing in Brave, and turn videos into ready-to-share GIFs, without bouncing between third-party downloader and converter sites.

## Status

Planning. This folder contains documentation only. Delivery shape, trigger, and implementation approach are chosen and validated by a throwaway feasibility spike: a pure Brave extension built with TypeScript, WXT, and React, converting locally with FFmpeg.wasm (two-pass palette) and gifsicle.wasm in an offscreen document. The design is approved and an implementation plan is written; product code has not started.

## The idea in one breath

Scroll X, open the post with a video or GIF, click XGif in the toolbar, confirm, and get the file.

- Videos download at the highest available quality and convert to GIFs.
- X "GIF" posts, which are really silent looping videos, also come out as true `.gif` files.
- Three quality presets in the popup: Match source (default, capped at 1080p), Balanced, and Compact. The popup remembers your last choice.
- Every finished GIF gets one light, automatic optimization pass. The earlier ~8 MB size target is deferred for now.
- The finished GIF lands in Brave's Downloads folder as `xgif-YYYY-MM-DD_HH-MM-SS.gif`.
- The popup shows progress and the result; closing it doesn't cancel the job.
- No separate tabs, no pasting links, no manual uploads.

## Docs

- [Product brief](docs/product-brief.md): the manual workflow being replaced, known requirements, and open questions.
- [Design](docs/superpowers/specs/2026-12-31-xgif-design.md): the approved technical design for XGif.
- [Implementation plan](docs/superpowers/plans/2026-12-31-xgif-implementation.md): task-by-task build plan for v1.
- [Decisions](docs/decisions.md): choices made so far, as the project takes shape.
- [Agent notes](AGENTS.md): context and guardrails for AI coding agents working in this repo.
