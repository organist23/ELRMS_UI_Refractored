# Proof: existing core logic was not changed

**Feature:** [README.md](README.md) · **Branch:** `feature/leave-corrections` · **Baseline:** `main` at `a6cdbbf`

The corrections are built **next to** the core, not inside it. Every balance change is made by the
existing Approve / Undo Approval / Undo Deduction / Redo Deduction / Monetize actions, unchanged. The one
new balance change (reversing a monetization) is in a new file and uses the existing ledger writer.

## Summary

| Check | Result |
|---|---|
| Tracked files outside `docs/` | 90; **81 byte-identical** to `main`, 9 changed |
| Protected server files (leaves, tardy, monetization, accrual, employees, leave card, ledger, closed month, rollover guard, leave types, auth, constants, schema, migrations, db) | **All byte-identical** |
| Server files changed | `server/index.js`: **1 line added** (route mount), nothing removed |
| New server file | `server/routes/corrections.js` (uses only existing helpers: `assertMonthOpen`, `isClosedSql`, `getRolloverStatus`, `assertRolloverDone`, `LEAVE_TYPES`, `LEAVE_BALANCE_FIELD`, `balanceSnapshot`, `insertLedgerEntry`) |
| Database schema, migrations | Unchanged, no new table or column |
| Existing API endpoints | None changed or removed; 4 added (see README) |
| Leave card | Unchanged (`helpers/leaveCard.js`, `routes/leaveCard.js`, `pages/LeaveCardReport.jsx` byte-identical); corrections appear through ledger rows |
| Existing client behaviour | The three forms behave exactly as before when opened without the new `edit` prop (see section 3) |
| New dependencies | None |

## 1. Protected core files, byte-identical to `main`

Git object id (first 10 characters), identical in `main` and on this branch:

```
same  7c5c35ec02  server/routes/leaves.js            (apply, approve, undo, reject, split pay, Force Leave rules)
same  fe07527270  server/routes/tardy.js             (deduct, undo, redo)
same  ea7b030d74  server/routes/monetization.js      (monetize)
same  bae683b1c3  server/routes/accrual.js           (monthly credits, rollover)
same  019d26d627  server/routes/employees.js         (manual balance adjustment)
same  07fbe45594  server/routes/leaveCard.js
same  a46010c920  server/helpers/leaveCard.js        (leave card rows from the ledger)
same  c947bd7c5d  server/helpers/ledger.js           (ledger writer, 9-balance snapshot)
same  584aa118cc  server/helpers/closedMonth.js      (closed-month lock)
same  0df619c9fa  server/helpers/rolloverGuard.js    (rollover lock)
same  a5f1ba25d9  server/helpers/leaveTypes.js
same  cbd14b0406  server/helpers/auth.js             (login sessions)
same  a0e9503b58  server/helpers/migrations.js
same  82add05d8a  server/constants.js
same  dc7959856e  server/schema.sql
same  1d799a1be2  server/db.js
same  03d46287cc  client/src/utils/api.js
same  591ff1bd2c  client/src/utils/dateInput.js
same  713360b98d  client/src/utils/leaveDays.js
same  6fca02a2c5  client/src/App.jsx
same  c001ade0bb  client/src/context/NotificationContext.jsx
same  64b209556c  client/src/pages/LeaveCardReport.jsx
```

## 2. The only change to an existing server file

```diff
 app.use(require('./routes/monetization'));
+app.use(require('./routes/corrections'));
 app.use(require('./routes/system'));
```

## 3. Every existing client line that was edited

`git diff main` on the client removes or edits only these lines. Each one is replaced by the same value
when the form is opened normally (no `edit` prop); the rest of the client diff is added lines.

| File | Old line | New line (normal use gives the same result) |
|---|---|---|
| PendingTable / HistoryTable / TardyTable | component signature | same signature `+ onEdit` (new optional prop) |
| EncodeLeaveModal | `({ employee, onClose, onSuccess })` | `+ edit = null` |
| EncodeLeaveModal | `reason: ''` | `reason: '',` then `...(edit?.initial \|\| {})`: adds nothing when `edit` is null |
| EncodeLeaveModal | `blockSubmit = filingLocked \|\| wellnessWarning \|\| isInvalidRange \|\| isSundayOnly` | `… \|\| saving` (`saving` is only set in edit mode) |
| EncodeLeaveModal | title "Encode Leave Application", button "Submit Application" | same text unless `edit` |
| EquivalentDayModal | signature; `useState('')`, `useState(defaultPeriod)`, `useState('')` | `+ edit = null`; same start values unless `edit` |
| EquivalentDayModal | title "Deduct Equivalent Day", button "Confirm Deduct" | same text unless `edit` |
| MonetizeModal | signature; `useState(now.getMonth() + 1)`, `useState(thisYear)`, `useState('')` ×2 | `+ edit = null`; same start values unless `edit` |
| MonetizeModal | year options `[thisYear - 1, thisYear, thisYear + 1]` | same list (adds the record's year only if it is outside it, in edit mode) |
| MonetizeModal | title "Monetize VL / SL", button "Confirm Monetize" | same text unless `edit` |

The submit handlers of the three forms are unchanged for normal use: edit mode returns early with its own
branch, before the original `api.post('/leaves/apply' | '/tardy/deduct' | '/monetization')` code.

## 4. Behaviour checks of the unchanged core

The API test calls the unchanged core actions and checks exact amounts:
approve SL 3 days → SL −3; Force Leave approve → FL −1 **and** VL −1 with an `FL_VL` ledger row;
undo → days restored with an `UNDO` row; tardy redo → VL −0.25 with a `TARDY` row; monetize VL 2 → VL −2.
All passed (see [TEST-REPORT.md](TEST-REPORT.md)).

## 5. All tracked files byte-identical to `main` (81)

```
same  5aebedf054  .gitignore
same  3b1384b657  README.md
same  3e6cf6a675  build/icon.ico
same  a547bf36d8  client/.gitignore
same  4aed7c2576  client/index.html
same  320e0acccc  client/package-lock.json
same  95a33db8dd  client/package.json
same  6893eb1323  client/public/favicon.svg
same  e9522193d9  client/public/icons.svg
same  730ccc0ce7  client/public/logo.jpg
same  6fca02a2c5  client/src/App.jsx
same  cc51a3d20a  client/src/assets/hero.png
same  6c9d69ce43  client/src/assets/typescript.svg
same  5101b674df  client/src/assets/vite.svg
same  d4c37d6ed0  client/src/components/Layout.jsx
same  714d2b22d4  client/src/components/Pagination.jsx
same  6ce412c4cf  client/src/components/PrivilegeTiles.jsx
same  39ac920774  client/src/components/Sidebar.jsx
same  88e289d6e1  client/src/components/dashboard/LeaveInsights.jsx
same  8d8675ce6a  client/src/components/dashboard/RolloverReminder.jsx
same  9710dc20cb  client/src/components/dashboard/dashboardCompact.css
same  6a0c138b72  client/src/components/dashboard/leaveCalendar.js
same  4fdfc0d375  client/src/components/dashboard/leaveInsights.css
same  5fc67544ea  client/src/components/dashboard/rolloverReminder.css
same  00e963b701  client/src/components/employees/CreditGuard.jsx
same  3e23d76858  client/src/components/employees/EmployeeDetails.jsx
same  4deeb61fed  client/src/components/employees/EmployeeList.jsx
same  2a1f99e54c  client/src/components/employees/MonthlyCreditsPanel.jsx
same  6a6a9e96e6  client/src/components/employees/MonthlyCreditsSection.jsx
same  44754a8a6a  client/src/components/employees/creditGuard.css
same  fab2bd8075  client/src/components/employees/monthlyCreditsSection.css
same  5b54a23be6  client/src/components/leaves/EmployeeLink.jsx
same  e4791d8b98  client/src/components/leaves/MonthClosedNote.jsx
same  8f4301a2a0  client/src/components/leaves/pendingTable.css
same  f0cf5ba7aa  client/src/components/modals/EditEmployeeModal.jsx
same  2cce310ada  client/src/components/modals/RegisterEmployeeModal.jsx
same  2c852fe775  client/src/components/modals/RolloverModal.jsx
same  c001ade0bb  client/src/context/NotificationContext.jsx
same  ef0272fad2  client/src/index.css
same  54b39dd1d9  client/src/main.jsx
same  11c1def53e  client/src/pages/Dashboard.jsx
same  84b7dd4b21  client/src/pages/Employees.jsx
same  64b209556c  client/src/pages/LeaveCardReport.jsx
same  c480427f50  client/src/pages/Ledger.jsx
same  dcea7764d4  client/src/pages/LedgerSummary.jsx
same  6832bed11b  client/src/pages/Login.jsx
same  52a8413baf  client/src/pages/Settings.jsx
same  3118a94072  client/src/pages/leaveCardReport.css
same  5d1ef3fafd  client/src/pages/ledgerHistory.css
same  03d46287cc  client/src/utils/api.js
same  591ff1bd2c  client/src/utils/dateInput.js
same  8d7c36fe86  client/src/utils/decimalInput.js
same  713360b98d  client/src/utils/leaveDays.js
same  6a2375219e  client/vite.config.js
same  54840094bd  main.js
same  6c6bc5f576  package-lock.json
same  b81299f92e  package.json
same  a4ea3472e8  preload.js
same  82add05d8a  server/constants.js
same  1d799a1be2  server/db.js
same  c951a00c29  server/dbConfig.js
same  cbd14b0406  server/helpers/auth.js
same  584aa118cc  server/helpers/closedMonth.js
same  a46010c920  server/helpers/leaveCard.js
same  a5f1ba25d9  server/helpers/leaveTypes.js
same  c947bd7c5d  server/helpers/ledger.js
same  a0e9503b58  server/helpers/migrations.js
same  0df619c9fa  server/helpers/rolloverGuard.js
same  726fc54936  server/package-lock.json
same  ae73fa8d61  server/package.json
same  bae683b1c3  server/routes/accrual.js
same  54241c1b6a  server/routes/auth.js
same  019d26d627  server/routes/employees.js
same  07fbe45594  server/routes/leaveCard.js
same  7c5c35ec02  server/routes/leaves.js
same  8f8ec5db55  server/routes/ledger.js
same  ea7b030d74  server/routes/monetization.js
same  a7d0a0a442  server/routes/stats.js
same  763bb42422  server/routes/system.js
same  fe07527270  server/routes/tardy.js
same  dc7959856e  server/schema.sql
```

## 6. Changed (9) and new files

```
 client/src/components/leaves/HistoryTable.jsx      |   6 +-
 client/src/components/leaves/PendingTable.jsx      |   4 +-
 client/src/components/leaves/TardyTable.jsx        |   6 +-
 client/src/components/modals/EncodeLeaveModal.jsx  |  37 +++++-
 .../src/components/modals/EquivalentDayModal.jsx   |  41 ++++++-
 client/src/components/modals/MonetizeModal.jsx     |  44 +++++--
 client/src/pages/Leaves.jsx                        | 133 +++++++++++++++++++++
 client/src/pages/approvalQueue.css                 |  24 ++++
 server/index.js                                    |   1 +
 9 files changed, 274 insertions(+), 22 deletions(-)
new: server/routes/corrections.js, client/src/utils/corrections.js,
     client/src/components/leaves/MonetizationTable.jsx, client/src/components/leaves/EditButton.jsx
```
