# API security: login sessions, local-only server, recovery code

**Branch:** `security/api-auth` · **Baseline:** `main` at `fbf42ef`
**Related:** [TEST-REPORT.md](TEST-REPORT.md) (all tests and results), [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) (proof that leave, credit, ledger and rollover logic did not change)

## Why this was needed

ELRMS stores personal data (names, TIN, GSIS policy numbers, leave records), which falls under the Data
Privacy Act (RA 10173). Before this change only the **screen** was protected, not the server behind it:

| Gap | What anyone could do |
|---|---|
| The login was only on the screen. The server never checked who was calling | Skip the login by writing one value in the browser storage (Developer Tools are in the app's View menu), or call the server directly to approve, undo, delete employees, generate credits, run a rollover or **download the whole database** |
| The server listened on every network card (`0.0.0.0:5000`) | Other computers on the office network could send those requests (unless Windows Firewall blocked the port) |
| Any website was allowed to call the server (`cors()` with no limit) | A malicious page opened in a browser on the same PC could read the data from `localhost:5000` and send it elsewhere |
| "Forgot Password" needed only the username | Anyone could type `admin` and a new password, taking over the account and locking out the real admin |
| No limit on wrong passwords | Guess passwords as fast as the PC allows |

## What changes

### For the admin

- **Log in each time the app starts.** Closing the app ends the session. A session also ends after
  **8 hours without use**; the app then returns to the login screen by itself ("Your session has ended.
  Please log in again." is what the server answers).
- **Logout** now also ends the session on the server.
- **5 wrong passwords** for a username pause logins for that username for **5 minutes**
  ("Too many failed attempts. Try again in 5 minutes.").
- **Forgot Password** now asks for this device's **recovery code** (see below). After a reset, everyone
  who was logged in is logged out. 5 wrong codes pause resets for 5 minutes.

Everything else works exactly as before: same screens, same numbers, same rules.

### For the system

| Fix | Where |
|---|---|
| The server accepts connections from **this device only** (`127.0.0.1`). The app always calls its own server (`localhost:5000`), so every installed device keeps working on its own. The MySQL connection is outgoing and is not affected, even if MySQL is on another PC | `server/index.js` (`HOST`, default `127.0.0.1`) |
| Every API request needs a session token, except login, the database check on the login screen (`GET` and `HEAD /api/ping`; `npm run electron:dev` waits for the server with a `HEAD` request), and the password reset (protected by the recovery code) | `server/helpers/auth.js` (`requireAuth`), mounted in `server/index.js` |
| Login returns a random 64-character token inside the user object the app already stores | `server/routes/auth.js` |
| The app sends the token with every request and returns to login on 401 | `client/src/utils/api.js`, `App.jsx` (logout), `Settings.jsx` (backup download) |
| Only the app's own page may call the API from a browser: `http://localhost:5173` (development) and the installed app (`file://`, sent as Origin `null`) | `server/helpers/auth.js` (`corsOptions`) |
| Recovery code field on the Forgot Password form | `client/src/pages/Login.jsx` |

No database schema change (sessions are kept in the server's memory), no new dependency, no endpoint
removed. One endpoint added: `POST /api/logout`.

## The recovery code (one per installed device)

Each installed device has its own server and its own `.env` file:

| | `.env` location |
|---|---|
| Development | `server\.env` |
| Installed app | `resources\.env` inside the ELRMS install folder (copied from `server\.env` when the installer is built) |

The code is the line `ADMIN_RECOVERY_CODE=XXXX-XXXX-XXXX-XXXX` in that file.

- **This PC:** a code was generated and added to `server\.env` on December 18, 2026. Keep it somewhere safe
  (printed, in a locked drawer), not on the same PC.
- **Every other device:** after installing, open `resources\.env` with Notepad (as administrator) and set
  your own code, at least 12 letters/numbers, in the same format as the example `ADMIN_RECOVERY_CODE=XXXX-XXXX-XXXX-XXXX` (make up your own; never reuse one from a document).
  Restart the app.
- **Installers:** an installer built from this PC copies `server\.env`, including this PC's code. Change the
  code on each device after installing.
- **No code set:** Forgot Password answers "Password reset is not set up on this device. Ask the system
  administrator to set ADMIN_RECOVERY_CODE in the .env file." Nothing else is affected.
- Case, spaces and dashes are ignored when typing the code.
- `.env` is never uploaded to GitHub (`.gitignore`).

## Advanced: allowing network access (not recommended)

If a device ever has to serve other computers, set `HOST=0.0.0.0` in its `.env`. Sessions and the
recovery code still protect the API, but the traffic is not encrypted. Leave it unset otherwise.

## Also recommended (not part of this change)

- Change the default `admin123` password if it is still in use (`server/schema.sql` creates it).
- Remove **Toggle Developer Tools** from the installed app's View menu (`main.js`), so staff cannot open
  the browser tools. With this change it no longer bypasses the login, but it still exposes the page.

## Incident during testing (December 18, 2026), resolved

Stopping the development server left its child server processes running. The first security test then
ran while one of them (started at 11:01 AM, old code, no login check) still listened on port 5000. Some of
the test's "must be refused" requests reached that old server and **really ran** at 2:20:29 PM: December
2026 credits were generated, a 2025 → 2026 rollover ran, and employee 062 was archived.

Resolved the same afternoon:

1. A full backup taken right before the test was saved:
   `Downloads\elrms_backup_before_security_test_2026-12-18.sql`.
2. The 2:20:29 PM changes were undone in one transaction and **every table was compared row by row** with
   that backup before saving, then compared again with a fresh dump: all 9 tables identical.
3. Only the AUTO_INCREMENT counters stay higher (MySQL never rolls them back), so new rows will skip some
   ID numbers. This is harmless.
4. The leftover processes started during testing were stopped. The test now **refuses to start** if
   anything answers on port 5000 (`127.0.0.1`, `::1` or the network address).

With this security change, such requests are refused (401) by any server running the new code.
