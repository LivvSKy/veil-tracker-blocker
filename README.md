# Veil Tracker Blocker

A lightweight Chrome extension (Manifest V3) that blocks third-party advertising, analytics and cross-site trackers. All data stays on your device.

## Features

| Tab | Features |
| --- | --- |
| Home | Per-page, daily and all-time counters, pause on a site, snooze (5m, 30m, 1h), clear site data |
| Blocking | Advertising, analytics, social, fingerprinting and cryptominer blocking, tracking ping blocking |
| Privacy | Third-party cookie blocking, Chrome ad API opt-out, tracking link cleaner, Global Privacy Control, referrer hiding, WebRTC IP protection, preloading off |
| Activity | 7-day chart, category totals, top trackers, recent blocks |
| Lists | Paused sites, custom block list, always-allow list |
| Settings | Badge counter, dark and light theme, export and import, reset statistics |

## Install

1. Download this repository (**Code > Download ZIP**) and extract it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the folder that contains `manifest.json`.
5. Pin Veil from the puzzle icon in the toolbar.

Keep the folder after installing, because Chrome loads the extension from it. After editing or updating files, press the reload button on the extension card.

Requires Chrome 111 or newer.

## Limitations

- The blocklist in `trackers.js` is a curated starter list, much smaller than lists such as EasyPrivacy. Add domains there or in the Lists tab.
- Counters use `declarativeNetRequest.onRuleMatchedDebug`, which Chrome only provides to unpacked extensions. A Web Store build would still block, but would not count.
- Pausing a site stops request blocking there. Browser-wide settings, such as third-party cookie blocking, stay on.
- Blocking can break some pages. Pause the site if that happens.
- This extension reduces tracking but does not make you anonymous. It does not hide your IP address from websites.

## Project structure

```
manifest.json   Extension configuration
background.js   Blocking rules, privacy settings, statistics
trackers.js     Tracker domains and URL parameters
gpc.js          Global Privacy Control page signal
popup.*         User interface
icons/          Toolbar icons
```
