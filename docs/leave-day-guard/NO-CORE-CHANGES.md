# Proof: existing core logic was not changed

**Baseline:** `a47ad51` · **Covers:** the complete feature (steps 1 to 4)

- Of the 102 app files in the baseline (everything outside `docs/`), **98 are byte-identical**, 4 changed and
  none was removed.
- Every existing server file except `server/index.js` is **byte-identical** to the baseline.
- `server/index.js` has **two added lines** and nothing removed:

```diff
+app.use(require('./routes/leaveGuard')); // duplicate leaves and holidays; must stay before leaves and corrections
 app.use(require('./routes/leaves'));
 ...
 app.use(require('./routes/corrections'));
+app.use(require('./routes/holidays'));
 app.use(require('./routes/system'));
```

- Three existing client files changed:
  - `client/src/pages/Settings.jsx`: one new tab.
  - `client/src/pages/Leaves.jsx`: one added line, the id of the leave being edited.
  - `client/src/components/modals/EncodeLeaveModal.jsx`: the day check and its messages. With no holiday and no
    duplicate, Encode sends the same request as before. Its own day counting (`countLeaveDays` and the typed
    dates) is unchanged. Edit always sends the server's count.
- The edit steps in `client/src/utils/corrections.js` (check, Undo, save, Approve, put back) are byte-identical.
- `server/routes/leaveGuard.js` only reads. It refuses a request, or passes it on unchanged to the original
  handler. Approve, Undo and Reject do not go through it.
- **Behaviour check:** the same 21 apply, approve, undo and reject calls give identical answers, balances,
  ledger rows and stored leaves with and without the guard (`tests/guard_api_test.js`).
- The holiday routes write only to the new `holidays` table. The test compares balances, leaves and ledger before
  and after every holiday action, and they are identical.

## Git object ids, baseline and now

```
same  82add05d8a  server/constants.js
same  1d799a1be2  server/db.js
same  c951a00c29  server/dbConfig.js
same  cbd14b0406  server/helpers/auth.js
same  584aa118cc  server/helpers/closedMonth.js
same  a46010c920  server/helpers/leaveCard.js
same  a5f1ba25d9  server/helpers/leaveTypes.js
same  c947bd7c5d  server/helpers/ledger.js
same  71a8f3c3e2  server/helpers/migrations.js
same  0df619c9fa  server/helpers/rolloverGuard.js
same  726fc54936  server/package-lock.json
same  ae73fa8d61  server/package.json
same  bae683b1c3  server/routes/accrual.js
same  54241c1b6a  server/routes/auth.js
same  b43ddcc1d2  server/routes/corrections.js
same  019d26d627  server/routes/employees.js
same  07fbe45594  server/routes/leaveCard.js
same  7c5c35ec02  server/routes/leaves.js
same  8f8ec5db55  server/routes/ledger.js
same  ea7b030d74  server/routes/monetization.js
same  a7d0a0a442  server/routes/stats.js
same  763bb42422  server/routes/system.js
same  fe07527270  server/routes/tardy.js
same  7cb77eb4b0  server/schema.sql
same  713360b98d  client/src/utils/leaveDays.js
same  05796f5497  client/src/utils/corrections.js
same  6a0c138b72  client/src/components/dashboard/leaveCalendar.js
same  557fc5c1a3  client/src/pages/LeaveCardReport.jsx
```

To check again (no output means identical):

```
git diff a47ad51 --stat -- server/routes/leaves.js server/routes/corrections.js server/routes/tardy.js server/routes/monetization.js server/routes/accrual.js server/routes/employees.js server/routes/leaveCard.js server/helpers/leaveCard.js server/helpers/ledger.js server/helpers/closedMonth.js server/helpers/rolloverGuard.js server/helpers/leaveTypes.js server/helpers/auth.js server/helpers/migrations.js server/constants.js server/schema.sql
```
