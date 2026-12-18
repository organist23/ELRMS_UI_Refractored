# Test report: rollover reminder and guards

**Date:** December 18, 2026 · **Branch:** `feature/rollover-reminder-guards` · **Baseline:** `main` `6f2bdff`

## Summary

| Test | How | Result |
|---|---|---|
| Client build (Vite) | `vite build` | **Pass**, no warnings or errors |
| Server syntax | `node --check` on the 5 changed/new server files | **Pass** |
| Data cleanup of the Dec 18 rollover | Dry run, then one transaction committed only after all safety checks passed; all 184 leave cards compared before/after | **Pass**, 0 problems |
| API test ([tests/rollover_api_test.js](tests/rollover_api_test.js)) | Real route files on the real MySQL database, inside one transaction that is rolled back | **42 passed, 0 failed** |
| Database after the API test | Row counts and balance totals compared before/after | **Identical** (nothing saved) |
| Force Leave regression (from the earlier FL change) | Same harness as before, rolled back | **Same results as before** |
| UI end-to-end ([tests/rollover_ui_test.js](tests/rollover_ui_test.js)) | Headless Chrome on the live app (Vite :5173 + server :5000) | **25 passed, 0 failed** |
| Browser errors during the UI test | Console errors and exceptions on Dashboard, Employees, Settings, Approval Queue, Ledger History, Ledger Summary | **0** |
| Save requests during the UI test | Any `POST`/`PUT`/`DELETE` sent to the server | **0** (read-only test) |

No step was skipped. Every failure found during testing was investigated (see "Problems found and fixed").

## How the "January" state was tested

All 184 active employees were added in 2026, so today no rollover is pending. To test the real situation
of an admin who has not run the 2026 rollover by January 5, 2027:

- **API test:** the clock of the test process is set to January 5, 2027. The routes then see the real
  database exactly as it will look on that day: no 2026 rollover row, and employees added before 2027.
- **UI test:** the browser rewrites only the `/api/system/audit` answer to "January 2027, rollover pending".
  Everything else on the page is real.

## API test output

```
test employee 062 | server year 2026

A. Rollover done (normal state): everything works as before
  PASS A1 audit: rollover not pending
  PASS A2 file a leave -> 200
  PASS A2 leave saved as Pending Approval
  PASS A3 tardy deduct -> 200
  PASS A3 VL reduced by exactly 0.125
  PASS A4 monetization -> 200
  PASS A4 VL -0.5 and SL -0.25 exactly

A5. Rollover year check
  PASS A5 rollover from 2026 refused (400, not ended)
  PASS A5 rollover from 2027 refused (400, not ended)
  PASS A5 rollover with invalid year refused
  PASS A5 rollover 2025 refused: no employee existed in 2025 (prevents a repeat of Dec 18)
  PASS A5 refused rollovers changed nothing

B. Clock set to January 5, 2027: the admin has not run the 2026 rollover yet
  PASS B1 audit: rollover pending
  PASS B2 file a leave -> 400 Rollover Required
  PASS B2 no leave saved
  PASS B3 tardy deduct -> 400 Rollover Required
  PASS B3 no tardy row, VL unchanged
  PASS B4 monetization -> 400 Rollover Required
  PASS B4 VL/SL unchanged
  PASS B5 rollover 2027 (not ended) still refused
  PASS B5 rollover 2025 refused: no employee existed then
  PASS B5 generate credits -> refused by the existing check (unchanged)

B6-B8. Still allowed while pending (old-year work)
  PASS B6 approve the leave filed earlier -> 200
  PASS B6 VL reduced by exactly 1
  PASS B7 undo approval -> 200, VL restored
  PASS B8 undo tardy deduction -> 200, VL +0.125

B9. Run the 2026 rollover while pending
  PASS B9 rollover -> 200
  PASS B9 forwarded VL/SL = balances at that moment
  PASS B9 VL/SL balances not reset
  PASS B9 privileges reset (Force 5, Special 3, Wellness 5)
  PASS B9 archive row 2026 = forwarded
  PASS B9 all 184 active employees: forwarded = balance, VL/SL kept, privileges reset, archive row saved
  PASS B9 archived (inactive) employees untouched
  PASS B9 one ledger "Yearly Initialization (2026 -> 2027)" row per active employee
  PASS B9 2027 leave card starts from the 2026 forwarded balance
  PASS B9 rollover 2026 a second time -> existing "already completed" check
  PASS B10 audit: rollover no longer pending
  PASS B10 filing works again -> 200
  PASS B10 tardy deduct works again -> 200
  PASS B10 monetization works again -> 200
  PASS B11 generate January 2027 credits -> 200, VL/SL +1.25 exactly
  PASS ROLLBACK: database identical to before the test

RESULT: 42 passed, 0 failed
```

What this proves:

- **Normal state (A):** filing, tardy deduction and monetization work and change balances by the exact amounts, as before.
- **Year check (A5):** the current and next year are refused; an invalid year is refused; 2025 is refused because no employee existed then (this prevents a repeat of December 18).
- **Pending (B1–B5):** new filings, tardy deductions and monetization are refused with no row saved and no balance change; credit generation stays refused by the existing check.
- **Old-year work (B6–B8):** approve, undo approval and undo tardy still work while pending.
- **Rollover (B9–B11), all 184 active employees:** forwarded VL/SL equal the balances at that moment; VL/SL are not reset; privileges reset to the defaults (Paternity 7 for men, 0 for women); one archive row and one ledger row each; archived employees untouched; the 2027 leave card starts from the 2026 forwarded balance; a second run is refused by the existing check; afterwards filing, tardy, monetization and January credits (+1.25 exactly) work again.
- **Rollback:** the database is identical to before the test.

## Force Leave regression output (unchanged logic)

```
1 file FL 3d with VL=1 -> 400 Not enough VL to cover Force Leave. ... Remaining VL: 1.000
  regular VL filing still allowed -> 200
2 file FL 3d -> 200
  approve -> success, VL 4.792 -> 1.792, FL 5.000 -> 2.000
  card: FL - 3 | w/pay 3 ; privilege card: Force Leave | 3
3 undo -> success, VL 4.792, FL 5.000 (restored)
2b approve with VL=1 -> "Approve blocked: VL (1.000) is not enough to cover 3 day(s) of Force Leave."
4 reject -> success
ROLLED BACK
```

## UI end-to-end output

```
U1. Dashboard today (real server data)
  PASS U1 reminder shown in December
  PASS U1 shows 2026 -> 2027 and "in 14 days"
  PASS U1 checklist reflects December credits
  PASS U1 checklist matches Pending Approval tile
  PASS U1 Annual Maintenance banner not shown
U2. Audit re-checked when the window regains focus
  PASS U2 focus -> audit fetched again
U3. Simulated January: rollover pending
  PASS U3 Dashboard switches to Annual Maintenance banner (no reload)
  PASS U3 December reminder hidden
  PASS U3 Encode shows "Rollover Required..."
  PASS U3 Tardy and Monetize greyed with "Rollover Required" tooltip
  PASS U3 Confirm Generate disabled "Rollover Required First"
  PASS U3 clicking "Rollover Required..." opens no window
  PASS U3 clicking "Deduct For Tardy" opens no window
  PASS U3 clicking "Monetize VL / SL" opens no window
U4. Back to real state: buttons work normally
  PASS U4 "Encode Leave Application" enabled and opens its window
  PASS U4 "Encode Leave Application" window closed without saving
  PASS U4 "Deduct For Tardy" enabled and opens its window
  PASS U4 "Deduct For Tardy" window closed without saving
  PASS U4 "Monetize VL / SL" enabled and opens its window
  PASS U4 "Monetize VL / SL" window closed without saving
U5. Rollover window (Settings) refuses a year that has not ended
  PASS U5 default source year 2025, max 2025, Start enabled
  PASS U5 2026: warning shown and Start disabled
  PASS U5 back to 2025: Start enabled again (not pressed)
U6. Other pages still load without errors
  PASS U6 no save/update requests were sent during the whole test
  PASS U6 no browser errors on any page

RESULT: 25 passed, 0 failed
```

Screenshots taken by the test: [December reminder](screenshots/ui_u1_dashboard_december.png),
[January, pending](screenshots/ui_u3_dashboard_pending.png), [Rollover window](screenshots/ui_u5_rollover_modal.png).

## Problems found and fixed during testing

| Problem | Cause | Fix |
|---|---|---|
| API test found no test employee | All employees were added in 2026, so "added before this year" matched none | Test the real January 2027 situation with a test-process clock |
| Check B11 could never fail | Mistake in the test (compared a value with itself) | Rewritten to compare VL/SL before and after generating (+1.25) |
| 6 UI checks failed on the first run | Test mistakes: labels are uppercase on screen (CSS), one button search matched two buttons, and reopening the same page did not reload it | Test fixed (text matching, exact button labels, page reload). The app was not changed for these |
| Warning in the Rollover window pushed the target-year box out of line | Layout | Warning moved below the year row; UI test rerun: 25/25 |
| After the data cleanup, 2025 could be rolled over again (same mistake as Dec 18) | The finished-year check alone allows any past year | New server check: refuse a year in which no active employee existed. API test rerun: 42/42 |

## Data cleanup verification

| Check | Result |
|---|---|
| Backup before cleanup | `Downloads\elrms_backup_before_rollover_cleanup_2026-12-18.sql`, 2.18 MB, all 10 tables |
| Dry run | 0 problems, rolled back |
| Real run | 0 problems, committed |
| Privileges restored | 109 employees (from their last ledger entry before the rollover) |
| Forwarded restored | 183 employees (from their registration entry; 1 already had the same value) |
| Rows removed | 184 ROLLOVER ledger rows, 184 archive rows, 2 log rows |
| 2026 leave cards, all 184 | Starting balance and all rows identical before and after; only the restored privilege balances differ |
| Audit after cleanup | No rollover pending (no employee was added before 2026) |

## Not tested live

Sending a refused rollover request to the running server on port 5000 was not done (it was blocked as a
risky action in this session), and the UI test does not press **Start Rollover**. The same route code was
tested against the real database in the API test above, including the refusal messages.

## How to run the tests again

```
node docs/rollover-reminder-guards/tests/rollover_api_test.js server
# with the app running (npm run dev):
node docs/rollover-reminder-guards/tests/rollover_ui_test.js <empty folder for Chrome profile and screenshots>
```
