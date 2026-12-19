# Code-review fixes: Settings (backup message, About tab, desktop links)

**Branch:** `fix/settings-review` (from `main` at `e34bc3b`)
**Proof:** [TEST-REPORT.md](TEST-REPORT.md) · [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md)

A code review of the Settings / About work found 7 issues (1 security, 2 already there before, 4 small).
All 7 are fixed. Only the Settings page, the About profile and the desktop shell (`main.js`,
`preload.js`) changed. **No server, API, database or leave / credit / ledger logic was touched.**

## What was wrong and what changed

| # | Problem (before) | Fix (now) |
|---|---|---|
| 1 | **Backup said "downloaded successfully" too early.** The message appeared as soon as the download started. In the desktop app a Save dialog opens next, and if the admin cancelled it, no file existed, but the green "success" message was already shown (risky before a yearly rollover). | The desktop app now reports how the save really ended. `main.js` watches the download and sends the result (`completed`, `cancelled` or `interrupted`) to the page through `preload.js` (`onDownloadDone`). The page first says "Choose where to save the backup file." and then **"Database backup saved: &lt;file name&gt;"** only when the file was written, "Backup not saved: the save was cancelled." when cancelled, or an error when the file could not be written. In a plain browser (dev mode) it says "Backup file prepared. Check your Downloads folder." |
| 2 | **Backup file could be cut off.** The temporary address of the backup data was released straight after the download started, which can break a large download while the Save dialog is open. | The address is kept until the save has ended (desktop) or for 60 seconds (browser), then released once. |
| 3 | **Security: any new window opened inside the app.** Links opening a new window (other than email) were allowed to open an app window, which gets the app's `preload` bridge. | New windows are **never** opened inside the app. Email links and web links (`http`/`https`) go to the computer's browser / email app; anything else (`file:`, `about:`...) is refused. |
| 4 | **Silent failure.** If the computer could not open the browser / email app, clicking the email did nothing and showed nothing. | A message box explains it and points to the **Copy** button. |
| 5 | **Gmail only.** Users without Gmail landed on a Google sign-in page. | Gmail stays the main action (as chosen). An **"Email app"** button next to it opens the computer's own email app (for example Outlook), with the same To and Subject. Copy stays. |
| 6 | **Narrow windows: half centred.** Under 720 px the photo and name were centred, but the email row and the "About Me" heading stayed on the left. | Both are centred too. |
| 7 | **Unused `photo` field.** `profile.json` had a `"photo"` value that the app never read, and the README told maintainers to change it. | Field removed; the README now says to change the photo import in `DeveloperProfile.jsx`. |

## Changed files

| File | Change |
|---|---|
| `main.js` | #3 deny every in-app window (web links to the browser, others refused); #4 message box when a link cannot be opened; #1 send each download's result to the page |
| `preload.js` | #1 `electronAPI.onDownloadDone(callback)` (returns a function that stops listening) |
| `client/src/pages/Settings.jsx` | #1/#2 backup messages follow the real save result; the data address is released after the save. The backup request itself is unchanged |
| `client/src/components/settings/DeveloperProfile.jsx` | #5 "Email app" (mailto) button |
| `client/src/components/settings/developerProfile.css` | #6 centring on narrow windows; link styling for the new button |
| `client/src/developer/profile.json`, `README.md` | #7 unused `photo` field removed; README corrected |

## Not changed

- `GET /api/system/backup` (the server side of the backup) and every other server file.
- Yearly rollover, monthly credits, leave, tardy, monetization, corrections, ledger and leave card logic.
- The Gmail compose link and the Copy button (still as before).

## Note for the installed app

`main.js` and `preload.js` are part of the desktop shell. Restart the app (or reinstall the built version)
to get fixes #1, #3 and #4; the screen changes need a rebuild of the client (`npm run electron:build`).
