# Product brief

> **Later changes (see [decisions.md](decisions.md)):** the original brief below is kept as the starting point. Since v0.3.0, Settings lets the user pick the lossy level (15–30) and a frame-rate cap for each preset; the three presets, fixed resolution caps, and no-size-estimate rules still stand (v0.4.4 changed Compact's default FPS cap to 12). Popup Appearance and Theme palettes were added in v0.2/v0.3; v0.4.0 retires the Aubergine palette theme in favor of a dark-only OLED theme and makes Aubergine Neutral the default in both modes (light mode initially listed Aubergine Neutral and Legacy Slate only; v0.4.9 adds Teal Slate, Legacy Slate's palette with teal accents, in both modes).

## One-liner

Download the video or GIF from an X post directly in Brave and convert it to a GIF, with a light automatic optimization pass, without leaving X.

## The problem

Saving a video or GIF from X currently means hopping between two third-party sites for every post:

1. Scroll X until a video or GIF catches my eye.
2. Open the post link, go to <https://twittervideodownloader.com/en/>, and paste it there.
3. When quality options appear, choose the highest one.
4. Go to <https://ezgif.com/video-to-gif>, upload the video, and convert it to a GIF.
5. If the GIF is too large (usually above 8 MB), go to <https://ezgif.com/optimize> and optimize it with the default options.

It is slow, manual, and depends on third-party sites for something that should be one action.

## What I want instead

While scrolling X in Brave, I open a post, click the PryGif toolbar icon, and confirm once to get the media:

- A video is downloaded at the highest available quality and converted to a GIF.
- A post that is an X "GIF" (served as a silent looping video) also comes out as a true `.gif`, not the original video file.
- If the post itself has more than one video or GIF, I pick which one to grab.
- Every finished GIF gets one light, automatic optimization pass (lossy compression level around 15–30). There is no strict size target for now.
- The popup offers three quality presets—Match source (default), Balanced, and Compact—and remembers my last choice. Match source never exceeds 1080p; there are no custom fields and no size estimates.
- The finished GIF saves automatically to Brave's Downloads folder, named with a local date-and-time stamp (e.g. `prygif-2026-12-31_14-05-32.gif`). Only the GIF is saved.
- No site hopping, no manual uploading, and ideally no pasting links by hand (a paste-a-link fallback is a nice-to-have).

## Known requirements

- Runs as a pure Brave extension on desktop (the user's browser; currently Windows). No separate helper app or remote service is required for v1.
- Triggered from the Brave toolbar icon, which opens a confirmation popup; no buttons are injected into X.
- Works only on a focused post page on `x.com` or `twitter.com` (with or without `www.`), e.g. `https://x.com/<user>/status/<id>`, opened from the feed or elsewhere. It does not activate on the feed, profiles, search, or other non-post views.
- Assumes the user is logged in to X in Brave; uses the active page/session with no separate login flow or stored credentials. Posts that require login, are age-restricted, or are follower-only/protected are in scope when the logged-in session can view and play them; PryGif does not bypass restrictions. If no playable media is available, the popup says so.
- Video download chooses the highest quality option when a choice exists.
- Videos convert to GIF using mature local engines, not a hand-written encoder; working choice is FFmpeg plus gifsicle/lossygif, with gifski as an option.
- Both video posts and X "GIF" posts produce a true `.gif` file; the original looping video is not returned.
- If the focused post contains more than one video/GIF, the popup lists only those items and the user picks one before choosing a preset; one item per grab. Photos, replies, and quoted posts are ignored.
- Every finished GIF gets one automatic light optimization pass at lossy compression level 15–30. There is no strict size target for now; the ~8 MB cap is deferred.
- Popup quality presets: Match source (default; source frame rate, resolution scaled down to at most 1080p), Balanced (shorter side ≤720 px, ≤15 fps), and Compact (shorter side ≤480 px, ≤15 fps). Presets scale down only; the popup remembers the last choice.
- No preset outputs above 1080p ("shorter side ≤1080 px"). No pre-conversion size estimate is shown.
- Finished GIF saves automatically to Brave's Downloads folder, with no forced save dialog or subfolder; if Brave is set to ask where to save files, that browser setting still applies.
- Only the finished `.gif` is saved, not the source video. Filename format: `prygif-YYYY-MM-DD_HH-MM-SS.gif` in local 24-hour time.
- Feedback: popup shows “Converting…” then “Optimizing…”; on success it shows “Saved to Downloads,” the filename, actual file size, and a “Show in folder” button until closed. Closing the popup does not cancel the job; the toolbar icon shows busy, done, or failed. No system notifications in v1.
- While a job is fetching, converting, or optimizing, the popup offers Cancel: it stops the job immediately, saves nothing, shows “Stopped,” and frees PryGif for a new grab. Cancel is not offered once saving has started.
- GIF rendering defaults: two-pass palette workflow with `palettegen=stats_mode=diff`, `paletteuse=dither=sierra2_4a`, infinite loop, no audio; one gifsicle optimization pass at `-O2 --lossy=30`.
- Long sources (over roughly 60 seconds initially; threshold tunable): the popup shows the duration and warns that the GIF will be very large and may be slow or fail, but still allows “Grab anyway.” No silent truncation; conversion failures are reported plainly.
- One grab at a time in v1; no queue, batch, or keyboard shortcut. While a job is running, another post's popup says PryGif is still working on the previous GIF. Job tracking stays queue-friendly so a queue can be added later without redesign, though no queue UI or behavior exists in v1.
- Scope boundaries: X posts on `x.com`/`twitter.com` only; not a general-purpose downloader, not a media library or manager, and no paid APIs or hosted backend.
- Simple: one obvious action per post, zero or near-zero configuration.

## Open items

Product decisions are recorded in [decisions.md](decisions.md), and the technical design is in [the design doc](superpowers/specs/2026-12-31-prygif-design.md). Deferred:

- If the ~8 MB cap is revisited later, decide whether it is a hard cap or a best-effort pass with a warning.

## What success looks like

Scrolling X in Brave, I spot a video or GIF, open the post, click the PryGif toolbar icon, confirm, and end up with a shareable GIF after a light automatic optimization pass—without opening another tab or thinking about settings.

## Risks and things to keep in mind

- X can change its page markup and media URLs at any time; anything that reads the page is inherently fragile.
- The current third-party sites carry ads and reliability/privacy questions; the project exists partly to remove that dependency.
- A remote conversion service would keep some of those privacy, reliability, and dependency concerns.
