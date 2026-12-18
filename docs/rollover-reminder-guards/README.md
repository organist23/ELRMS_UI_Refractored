# Yearly rollover: December reminder and safety guards

**Branch:** `feature/rollover-reminder-guards`
**Baseline:** `main` at commit `6f2bdff`
**Related:** [TEST-REPORT.md](TEST-REPORT.md) (all tests and their results), [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) (proof that existing logic was not changed)

## Why

The Yearly Rollover copies each employee's VL/SL into "Forwarded", resets privilege leaves and saves
a yearly archive row. Before this change:

- Nothing warned the admin before New Year. The reminder appeared only on January 1.
- While the rollover was pending, only the **Encode Leave** button was blocked, and only in the screen.
  A tardy deduction or monetization done in January before the rollover changed the old year's snapshot.
- The Rollover window accepted **any** source year, including the current one. Rolling over 2026 during
  December 2026 would forward balances before December credits and reset privileges mid-December.
- The Dashboard checked the rollover status only when the page was opened.

## What changes for the admin

### 1. December reminder on the Dashboard

During December (server date), a blue card appears above the stat tiles:

> **YEAR-END ROLLOVER COMING UP** `in 14 days`
> The **2026 → 2027** rollover opens on January 1, 2027. Until it is run in Settings, new leaves,
> tardy deductions, monetization and 2027 credits will wait.
> ○ December credits not generated yet  ✓ No pending approvals

- The countdown is the number of days until January 1.
- The checklist turns green when December credits are generated and when no leaves are waiting for approval.
- The card hides itself outside December, and in January when the "Annual System Maintenance" banner takes over.

![December reminder](screenshots/ui_u1_dashboard_december.png)

### 2. While the rollover is pending (from January 1 until it is run)

| Action | Before | Now |
|---|---|---|
| Encode Leave (screen) | Blocked: "Rollover Required..." | Same |
| **File a leave (server)** | Allowed | **Refused**: "Rollover Required: Filing a leave is not allowed until the Yearly Rollover for 2026 is completed in Settings." |
| **Deduct For Tardy** (screen and server) | Allowed | **Blocked** (button greyed, server refuses) |
| **Monetize VL / SL** (screen and server) | Allowed | **Blocked** (button greyed, server refuses) |
| Generate monthly credits | Blocked | Same (unchanged) |
| Approve / reject / undo leaves, undo/redo tardy | Allowed | Same: still allowed, so December work can be finished before the rollover |

![Dashboard in January while the rollover is pending (simulated in the test browser)](screenshots/ui_u3_dashboard_pending.png)

On the Employees page, Encode shows "Rollover Required...", and Deduct For Tardy and Monetize VL / SL are greyed out with a "Rollover Required" tooltip. Clicking them opens nothing.

### 3. Only a finished year can be rolled over

- **Settings → Yearly Rollover:** the highest year you can enter is last year. Entering the current or a
  future year shows "2026 has not ended yet. The latest year you can roll over is 2025." and disables
  **Start Rollover**.
- **Server:** the rollover request is refused for the current or a future year:
  "Cannot roll over 2026 yet. A year can only be rolled over after it ends (from January 1, 2027)."
- **Server:** a year in which no active employee existed yet is refused too:
  "Nothing to roll over for 2025: no active employee was added in or before 2025. Running it would reset
  this year's privilege leaves." This is what happened on December 18, 2026 (see "Data cleanup" below).
  The Rollover window shows this message when **Start Rollover** is pressed.
- The existing "already been completed" check still applies.

![Rollover window refusing 2026](screenshots/ui_u5_rollover_modal.png)

### 4. The Dashboard notices New Year without a reload

The Dashboard re-checks the rollover status when the window comes back into view and every 10 minutes.
If the app is left open over New Year, the December card is replaced by the "Annual System Maintenance"
banner within 10 minutes.

## Your data today

All 184 active employees were added to the database in 2026, so no rollover is due now. The first real
rollover is **2026 → 2027, from January 1, 2027**.

## Data cleanup done on December 18, 2026 (database `elrms_test`)

On December 18, 2026 at 1:24 PM a "2025 → 2026" rollover was run from Settings, at the end of the year
it was meant to open. It:

- reset privilege leaves of all 184 active employees, wiping 2026 usage for 109 of them
  (e.g. Wellness for 94, Special for 64, Force for 4, Solo Parent for 4);
- copied the December 2026 balances into "Forwarded" and an archive row labelled 2025;
- did **not** change the 2026 leave cards: the leave card ignores an archive year from before the
  employee was registered (checked: all 184 cards identical before and after the cleanup, except the
  restored privilege balances shown on them).

With your approval it was undone:

1. **Backup first:** `Downloads\elrms_backup_before_rollover_cleanup_2026-12-18.sql` (full database,
   made with the app's own backup feature). Importing it restores the state before the cleanup.
2. **Dry run**, then the real run in **one transaction**, committed only because every safety check
   passed (nothing changed after the rollover, values match, row counts exact).
3. Restored for each employee: privilege leaves from their last ledger entry before the rollover, and
   "Forwarded" from their registration entry (the only other place it is ever set). VL and SL were not
   touched (the rollover never changes them).
4. Removed: 184 "Yearly Initialization (2025 -> 2026)" ledger rows, 184 archive rows (2025), 2 log rows.

Result: 109 employees got their privilege balances back, 183 their original "Forwarded" value.
Example: employee 062 is back to VL 50.544, Forwarded 41.794, as shown on the screen before the rollover.
The script is kept in [data-cleanup/undo_rollover_2025.js](data-cleanup/undo_rollover_2025.js).

## Files

| File | Change |
|---|---|
| `server/helpers/rolloverGuard.js` | **New.** The same "rollover pending" rule as the existing audit, plus the "finished year with employees" check |
| `server/routes/leaves.js` | +5 lines: refuse new filings while pending |
| `server/routes/tardy.js` | +8 lines: refuse new tardy deductions while pending |
| `server/routes/monetization.js` | +4 lines: refuse monetization while pending |
| `server/routes/accrual.js` | +4 lines: refuse a rollover of the current or a future year, or of a year with no employees |
| `client/src/components/dashboard/RolloverReminder.jsx` + `.css` | **New.** The December card |
| `client/src/pages/Dashboard.jsx` | Shows the card; re-checks the audit on focus and every 10 minutes |
| `client/src/components/employees/EmployeeDetails.jsx` | Tardy and Monetize buttons follow the existing Encode "Rollover Required" pattern |
| `client/src/components/modals/RolloverModal.jsx` | Year limit, warning and disabled Start button |

No database schema change, no new API endpoint, no new dependency.

## Not changed (known limits)

- **Employees page refresh:** that page still checks the status when it is opened. If it is left open
  over New Year, its buttons stay enabled until you switch pages, but the server now refuses the action
  with the "Rollover Required" message, so nothing wrong is saved.
- **Skipped years:** only the previous year is checked. This cannot happen silently, because credit
  generation stays blocked for the whole year until the rollover is done.
- **Archived employees** are skipped by the rollover, as before. If one is reactivated later, there is
  no forwarded record for the archived years.
- **"Legacy employee"** still means "added to the database before this year" (`created_at`), as before.
