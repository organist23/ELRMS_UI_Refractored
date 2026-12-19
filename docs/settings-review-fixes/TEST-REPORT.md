# Test report: Settings code-review fixes

**Fixes:** [README.md](README.md) · **Date:** 2026-12-19 · **Branch:** `fix/settings-review`

## Results

| Test | Result |
|---|---|
| `tests/electron_shell_test.js`: the **real** `main.js` + `preload.js` in Electron | **10 passed, 0 failed** |
| `tests/settings_ui_test.js`: real Settings screens in headless Chrome, real server + database (rolled back) | **21 passed, 0 failed**, database identical after |
| Client build (`vite build`) | OK |
| `node --check main.js preload.js` | OK |
| Core files vs `main` | All identical (see NO-CORE-CHANGES) |

## Desktop shell test (real `main.js`, `preload.js`)

`shell.openExternal` and the message box are recorded instead of opening anything; downloads are saved to
a temporary folder (or cancelled) instead of showing the Save dialog. The test file is a small text file,
not a real backup.

| # | Check |
|---|---|
| — | Gmail compose link (new window and same window) goes to the browser; app page stays; no window in the app |
| — | `mailto:` link goes to the email app |
| 3 | Other web link with a new window opens in the browser, **not** inside the app |
| 3 | `window.open('https://…')` opens in the browser, no in-app window |
| 3 | `window.open('about:blank')` and `window.open('file:///…')` are refused and not handed out |
| 4 | When the email cannot be opened, a message box appears and points to the Copy button |
| 1 | `preload.js` exposes `onDownloadDone` |
| 1 | Saved download → the page receives `completed` with the file name, and the file exists |
| 1 | Cancelled save → the page receives `cancelled`, and no file exists |

## Settings screen test (real screens, rolled-back database)

| # | Check |
|---|---|
| — | Tabs General, Database, About; Settings still opens on Database |
| — | About: name, title, photo loaded; Gmail compose link (To + Subject, new window); Copy copies the address |
| 5 | "Email app" opens `mailto:` with the same address and subject |
| 1 | Browser: the message no longer says "downloaded successfully"; it says to check Downloads |
| 1 | Desktop (simulated `electronAPI` as `preload.js` provides it): first "Choose where to save the backup file.", then **"Backup not saved: the save was cancelled."** when cancelled, with no success message |
| 1 | Desktop: "Database backup saved: elrms_backup_2026-12-19.sql" only after the file is written |
| 1 | Desktop: write failed → error message |
| 2 | The temporary address is **not** released before the save ends, then released exactly once; the listener is removed |
| 6 | Narrow window (700 px): photo, email row and "About Me" heading are all centred (within 4 px) |
| — | No sideways scroll at 700 px; no browser errors |
| — | No write calls (only read-only `GET`s); the 4 backup requests answered 200 |
| — | Database identical to before the test (rollback fingerprint) |

## Running them

```bash
# needs the app's Vite server on :5173 (npm run electron:dev, or cd client && npm run dev)
npx electron docs/settings-review-fixes/tests/electron_shell_test.js "<repo folder>"
node docs/settings-review-fixes/tests/settings_ui_test.js "<scratch folder for screenshots>"
```

The UI test needs port 5001 free and Chrome installed. Screenshots show real data and are kept outside
the repository.
