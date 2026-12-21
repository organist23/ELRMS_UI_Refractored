# No dashboard flash before the login screen

**Date:** 2026-12-21 · **Baseline:** `20cd7a3`

## The problem
When ELRMS was closed without logging out, the next start showed the dashboard page for about 0.1 second before the login screen. The app trusted the login saved on the computer before asking the server. No employee data was shown, because the server refuses an expired login.

## The fix
A saved login is now checked with the server before any page is shown.

| When the app opens | Before | Now |
|---|---|---|
| Expired login | Dashboard, then Login | Login |
| Valid login (page reloaded) | Dashboard | Dashboard |
| No saved login | Login | Login |
| Server still starting | Dashboard without data | Plain background until the server answers |
| Server does not answer | Dashboard without data | Login after about 5 to 8 seconds |

## Core logic was not changed
- Of the 112 app files, 111 are identical to the baseline by git hash. Only `client/src/App.jsx` changed: 34 lines added, none removed.
- The server, the password check, the sessions and all leave computations are the same.

## Tests

| Test | Result |
|---|---|
| `tests/login_flash_test.js` with the fix | 15 of 15 passed |
| The same test with the old code | 5 failed, so it does detect the flash |
| `../leave-day-guard/tests/review2_ui_test.js` | 14 of 14 passed |
| `../leave-day-guard/tests/form_ui_test.js` | 24 of 24 passed |
| Client build | OK |

The tests use the real screens in Chrome and the real database. Everything was undone, and every table was the same afterwards. The installed desktop app was not tested.

## Run again
Needs the Vite dev server on port 5173 and port 5001 free. Do not save anything in ELRMS meanwhile.

    node docs/login-flash/tests/login_flash_test.js <scratch folder>
