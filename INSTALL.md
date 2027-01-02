# Install PryGif

PryGif ships in two builds: a zip you load as an unpacked extension in a Chromium-based browser, and a signed `.xpi` for Firefox on Windows and Linux. Download them from the [latest release](https://github.com/ltwt226/PryGif/releases/latest).

## Requirements

- **Brave desktop** (the primary target, on Windows) or another Chromium-based desktop browser, **version 123 or newer** — Chrome and Edge should also work.
- **Firefox desktop, version 128 or newer**, on **Windows or Linux**.
- A logged-in X session in that browser.
- Node.js and npm are **not** needed to install or use PryGif.
- Safari is **not** supported.

## Install

### Brave / Chromium

1. Download `prygif-<version>.zip` from the [latest release](https://github.com/ltwt226/PryGif/releases/latest) (under **Assets**).
2. Extract the zip into a folder you will keep, for example `Documents\PryGif`. Open the folder and confirm `manifest.json` sits directly inside it. Do not delete or move the folder after installing.
3. Open your browser's extensions page:
   - Brave: `brave://extensions`
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
4. Turn on **Developer mode** (top-right corner).
5. Click **Load unpacked** and choose the folder from step 2 — the folder itself, not the zip.
6. Optional: pin PryGif to the toolbar so its icon is always visible.
7. Refresh any X tabs that were already open before installing.

### Firefox

1. Download `prygif-<version>-firefox.xpi` from the [latest release](https://github.com/ltwt226/PryGif/releases/latest) (under **Assets**). Use the `.xpi` — it is the signed Firefox add-on.
2. Open the `.xpi` with Firefox: open the downloaded file from Firefox's Downloads list, drag it into a Firefox window, or on Linux use `about:addons` → gear icon → **Install Add-on From File…**.
3. Click **Add** when Firefox asks whether to add PryGif.
4. Accept the permissions prompt.
5. Refresh any X tabs that were already open before installing.

## Grab a GIF

1. Open a single X post that contains a video or GIF (not the home feed, a profile, or search results).
2. Click the PryGif icon in the toolbar.
3. Choose the media if the post has more than one, and pick a quality preset: **Match source**, **Balanced**, or **Compact**.
4. Click **Grab as GIF**. Clips longer than about 60 seconds show a warning and offer **Grab anyway** instead.
5. When it finishes, the popup says **Saved to Downloads** with the filename and a **Show in folder** button. The file is saved as `prygif-YYYY-MM-DD_HH-MM-SS.gif`.

You can close the popup while a GIF is converting — the job keeps running, and the toolbar icon shows when it is busy, done, or failed. Only one grab runs at a time. On Linux, **Show in folder** opens your default file manager at the Downloads folder.

## Updating

PryGif does **not** update automatically in either browser.

### Brave / Chromium

1. Download the new `prygif-<version>.zip` release.
2. Extract it into the **same folder** from the install step, replacing the old files.
3. Open `brave://extensions` (or `chrome://extensions` / `edge://extensions`) and click **Reload** on PryGif's card.
4. Refresh open X tabs.

Keeping the same folder path preserves your saved settings and preferences. If you load the new version from a different folder, it is treated as a separate extension and starts with default settings.

### Firefox

1. Download the new signed `prygif-<version>-firefox.xpi` from the [latest release](https://github.com/ltwt226/PryGif/releases/latest).
2. Open it with Firefox (or drag it into a Firefox window) and confirm the prompt to install the update over the existing add-on.
3. Refresh open X tabs.

Installing the newer signed `.xpi` over the existing add-on keeps your saved settings and preferences. PryGif has no automatic updates in Firefox, so repeat this for each new release.

## Uninstall

### Brave / Chromium

1. Open `brave://extensions` (or `chrome://extensions` / `edge://extensions`).
2. Click **Remove** on PryGif's card.
3. Delete the folder you extracted the zip into.

### Firefox

1. Open `about:addons`.
2. Find **PryGif** and click its options menu (…) → **Remove**.
3. Confirm the removal. GIFs you already saved stay in Downloads.

## Troubleshooting

| What you see | What to do |
|---|---|
| `Manifest file is missing or unreadable` (Brave / Chromium) | You selected the wrong folder. Choose the folder that directly contains `manifest.json`. |
| The browser warns about developer-mode extensions (Brave / Chromium) | This is normal for an unpacked extension. Keep **Developer mode** enabled on the extensions page. |
| Firefox says the add-on could not be installed because it is not verified | Use the signed `prygif-<version>-firefox.xpi` from the latest release (not the `-firefox.zip`) and make sure you have Firefox 128 or newer. Regular Firefox only installs Mozilla-signed add-ons. |
| Firefox did not update to a new release | PryGif has no automatic updates in Firefox. Download the new signed `.xpi` from the latest release and install it over the existing add-on; your settings are kept. |
| Popup says `Open a focused X post first.` | Open an individual X post page. PryGif does not run on the home feed, profiles, search results, or other pages. |
| Popup says `No video or GIF found in this post.` | Make sure the post contains a video or GIF. Protected or age-restricted posts only work if your logged-in session can already view and play them. |
| `PryGif couldn't read this post yet.` or `PryGif couldn't read this page.` | Wait for the post to finish loading, reload the post, then open PryGif again. Refresh X tabs after installing or updating. |
| `Could not convert this video. Try a smaller preset or try again.` | Pick **Compact** and try again. Very long or high-frame-rate clips take longer and need more memory. |
| PryGif says it is still working on the previous GIF | Only one grab runs at a time. Wait for it to finish, or reopen the popup and click **Cancel**. |
| **Show in folder** opens a file manager on Linux | It opens your default file manager at the Downloads folder. Open your Downloads folder directly if the window does not appear. |

## More

- [README](https://github.com/ltwt226/PryGif#readme) — features and permissions
- [Latest release](https://github.com/ltwt226/PryGif/releases/latest) — download the Brave/Chromium zip or the signed Firefox `.xpi`
- [Contributing](https://github.com/ltwt226/PryGif/blob/main/CONTRIBUTING.md) — development setup, checks, and project docs
- [Third-party notices](THIRD_PARTY_NOTICES.md) — licenses for the bundled conversion engines
