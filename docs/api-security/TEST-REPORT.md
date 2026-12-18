# Test report: API security

**Date:** December 18, 2026 · **Branch:** `security/api-auth` · **Baseline:** `main` `fbf42ef`

## Summary

| Test | How | Result |
|---|---|---|
| Client build (Vite) | `vite build` | **Pass** |
| Server syntax | `node --check` on every server file | **Pass** |
| End-to-end security test ([tests/security_e2e.js](tests/security_e2e.js)) | Starts the **real** `server/index.js` (CORS, auth check, every route) on port 5000 against the real database, inside one transaction that is always rolled back; then drives the real screens in headless Chrome | **51 passed, 0 failed** |
| Database after the test | Admin users, passwords, row counts, balance totals compared before/after | **Identical** |
| Read answers before/after ([tests/get_snapshot.js](tests/get_snapshot.js)) | The 19 read requests the app uses, answered by the old server before the change vs. the new server with a session | **Identical** (backup: only AUTO_INCREMENT counters ignored, see below) |
| Rollover guards test (from `docs/rollover-reminder-guards`) | Rerun on today's data | **42 passed, 0 failed** |
| Force Leave test (from the FL change) | Rerun on today's data | Same behaviour: approve VL −3, FL −3; undo restores both; low-VL approval blocked |

No check was skipped. Every failure during testing was investigated (see "Problems found and fixed").

## What the security test proves

- **S1 Local only:** `127.0.0.1:5000` accepts; `[::1]:5000` and the network address `172.27.96.1:5000` refuse.
- **S2 No session, no access:** all **26** protected routes answer 401 with no token, a malformed token and an unknown token (**78 requests**); the database is unchanged; the backup download is refused.
- **S3 Login:** wrong password 401 "Invalid credentials."; right password returns a 64-character token.
- **S4 Same answers:** with a session, all 19 read requests answer exactly as the old server did; writing (filing a leave) works.
- **S5 Logout and session end:** logout ends that session only; 8 hours idle ends a session.
- **S6 Attempt limit:** 5 wrong passwords → the 6th try is refused (429) even with the right password; other usernames are not affected; after 5 minutes it works again.
- **S7 CORS:** the app (`http://localhost:5173`, installed app `null`) is allowed; other websites and other local pages are not, including preflight requests.
- **S8 Recovery code:** username only (the old way) or a wrong code is refused and the password stays; the right code works (case and dashes ignored), ends old sessions; unknown username still 404; 5 wrong codes lock resets; a device without a code answers 403.
- **U Screens:** an old stored login without a token is sent to the login screen; wrong password shows the message; right password opens the Dashboard; every page and a leave card load with the session (37 API calls, all 200); the backup works; a session ended on the server sends the app back to login by itself; Logout ends the server session; Forgot Password shows the Recovery Code field, refuses a wrong code and accepts the right one; no browser errors.

## Security test output

```
Safety check: port 5000 free on 127.0.0.1, ::1, 172.27.96.1
Server running on port 5000
S1. Only this device can connect
  PASS S1 127.0.0.1:5000 accepts connections
  PASS S1 [::1]:5000 refuses connections (only this test server, on 127.0.0.1)
  PASS S1 network address 172.27.96.1:5000 refuses connections

S2. Every API route refuses requests without a login session
  PASS S2 all 26 protected routes answer 401 with no / bad / unknown token (78 requests)
  PASS S2 the refused requests changed nothing in the database
  PASS S2 database backup download refused without login

S3. Login
  PASS S3 wrong password -> 401 "Invalid credentials."
  PASS S3 right password -> 200 with username and a 64-character session token

S4. With a session, every read answers exactly as before the change
  PASS S4 all 19 read requests identical to the old server (backup: ignoring AUTO_INCREMENT counters only)
  PASS S4 a write with a session works as before (file a leave -> 200)

S5. Logout and session end
  PASS S5 second session works
  PASS S5 logout -> 200
  PASS S5 token after logout -> 401
  PASS S5 other session still works
  PASS S5 session idle for more than 8 hours -> 401 "Your session has ended. Please log in again."
  PASS S5 that session stays ended

S6. Wrong-password limit
  PASS S6 5 wrong passwords -> 401 each
  PASS S6 6th try, even with the right password -> 429 "Too many failed attempts..."
  PASS S6 other usernames are not locked
  PASS S6 after 5 minutes the right password works again

S7. Only the app itself may call the API from a web page (CORS)
  PASS S7 http://localhost:5173 (the app in development) allowed
  PASS S7 installed app page (Origin null) allowed
  PASS S7 other website (https://evil.example) not allowed
  PASS S7 other website preflight (OPTIONS) not allowed
  PASS S7 http://localhost:3000 (another local page) not allowed

S8. Forgot Password needs the recovery code
  PASS S8 recovery code is configured on this device
  PASS S8 username only (the old way) -> 401 "The recovery code is incorrect."
  PASS S8 wrong code -> 401
  PASS S8 password unchanged after refused resets
  PASS S8 right code (case and dashes ignored) -> 200 "Password updated successfully."
  PASS S8 old password no longer works
  PASS S8 new password works
  PASS S8 sessions from before the reset were ended
  PASS S8 right code, unknown username -> 404 (as before)
  PASS S8 5 wrong codes, then even the right code -> 429
  PASS S8 device without a recovery code -> 403 "Password reset is not set up on this device..."

U. Screens (headless Chrome on the real app)
  PASS U1 old-style stored login (no token) is sent back to the login screen
  PASS U2 wrong password shows "Invalid credentials." and stays on login
  PASS U3 right password opens the Dashboard and stores the session token
  PASS U4 all pages load their data with the session (37 API calls, all 200)
  PASS U4 still logged in after visiting every page and a leave card
  PASS U5 database backup works with the session (same request as the Backup button)
  PASS U6 session ended on the server -> app returns to the login screen by itself
  PASS U7 Logout returns to the login screen
  PASS U7 Logout also ended the session on the server
  PASS U8 Forgot Password form has a Recovery Code field
  PASS U8 wrong recovery code shows "The recovery code is incorrect."
  PASS U8 right recovery code shows "Password updated successfully!"
  PASS U8 the new password works
  PASS U9 no browser errors during the screen test
  PASS ROLLBACK: database identical to before the test (including admin users and passwords)

RESULT: 51 passed, 0 failed
```

## Problems found and fixed

| Problem | Cause | Fix |
|---|---|---|
| **First run reached a stray old server and changed real data** | Stopping the dev server left its child processes alive; one (11:01 AM, old code, no login check) still listened on port 5000 on all addresses. Some test requests went to it and ran for real at 2:20:29 PM | Data restored exactly (see [README.md](README.md#incident-during-testing-december-18-2026-resolved)); leftover processes stopped; the test now refuses to start if anything answers on port 5000 at any address |
| U4 counted "204" answers as failures | These are the browser's CORS preflight (`OPTIONS`) requests caused by the `Authorization` header, not errors | Test counts only real requests |
| U2/U8 did not find the messages | The messages are shown in uppercase badges (CSS); the test read the displayed text | Test reads the underlying text |
| S4 backup differed by 41 characters | Only `AUTO_INCREMENT = n` counters in the table definitions: MySQL never rolls them back, so ids used by rolled-back or restored rows stay used | Comparison ignores those counter numbers only; all data rows identical |

## Data restore verification (after the incident)

| Check | Result |
|---|---|
| Backup right before the test | `Downloads\elrms_backup_before_security_test_2026-12-18.sql` |
| Undone | 369 ledger rows, 1 credit log (Dec 2026), 184 archive rows, 2 rollover log rows; 184 balances and employee 062 restored from the backup |
| Row-by-row comparison inside the transaction | All 9 tables identical, committed |
| Independent fresh dump vs. backup | All tables identical, 0 differences |

The restore script is kept in [data-restore/restore_pre_test.js](data-restore/restore_pre_test.js).

## Not tested

- The **installed** (packaged) app was not built and run. Its page is loaded from `file://`, which browsers
  send as Origin `null`; the test checks that this origin is allowed (S7).

## How to run the test again

Stop every ELRMS server first (the test refuses to start if port 5000 answers), start only the screens
(`cd client && npm run dev`), then:

```
node docs/api-security/tests/security_e2e.js server <empty folder> <answers file from get_snapshot.js>
```
