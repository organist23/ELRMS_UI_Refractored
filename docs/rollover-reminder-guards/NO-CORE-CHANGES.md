# Proof: existing core logic was not changed

**Feature:** [README.md](README.md) · **Branch:** `feature/rollover-reminder-guards` · **Baseline:** `main` at `6f2bdff`

You asked for the rollover gaps to be fixed. That needs a few **new guard lines** inside protected server
routes. No existing line of server code was edited or removed. Every rule that existed before still runs
exactly as before, and the guards only add a refusal in front of it.

## Summary

| Check | Result |
|---|---|
| Tracked files | 87; **77 byte-identical** to `main`, 10 changed or new |
| Existing server lines removed or edited | **0** (server diff: additions only) |
| New server file | `server/helpers/rolloverGuard.js` (uses the same rule as the existing `/api/system/audit`) |
| Database schema, migrations | Unchanged, byte-identical (`schema.sql`, `helpers/migrations.js`) |
| Leave, credit, ledger, leave card, closed-month rules | Unchanged, byte-identical (`helpers/closedMonth.js`, `ledger.js`, `leaveCard.js`, `leaveTypes.js`) |
| Calculations inside the changed routes | Unchanged: verified by exact-amount checks in the API test (tardy −0.125, monetization −0.5/−0.25, approve −1, credits +1.25, Force Leave regression) |
| API endpoints | None added or removed; request and success response shapes unchanged |
| Routing, auth, context, utils, Electron, packages | Unchanged, byte-identical |
| New dependencies | None |

## 1. Protected core files that are byte-identical to `main`

Git object id (first 10 characters), same before and after:

```
same  584aa118cc  server/helpers/closedMonth.js
same  a46010c920  server/helpers/leaveCard.js
same  c947bd7c5d  server/helpers/ledger.js
same  a5f1ba25d9  server/helpers/leaveTypes.js
same  a0e9503b58  server/helpers/migrations.js
same  019d26d627  server/routes/employees.js
same  8f8ec5db55  server/routes/ledger.js
same  07fbe45594  server/routes/leaveCard.js
same  a7d0a0a442  server/routes/stats.js
same  763bb42422  server/routes/system.js
same  97f18532fd  server/routes/auth.js
same  be43f5100b  server/index.js
same  1d799a1be2  server/db.js
same  dc7959856e  server/schema.sql
same  82add05d8a  server/constants.js
same  54840094bd  main.js
same  a4ea3472e8  preload.js
same  b81299f92e  package.json
same  95a33db8dd  client/package.json
same  36f7a5786e  client/src/App.jsx
same  0c068b95a4  client/src/utils/api.js
same  591ff1bd2c  client/src/utils/dateInput.js
same  8d7c36fe86  client/src/utils/decimalInput.js
same  713360b98d  client/src/utils/leaveDays.js
same  c001ade0bb  client/src/context/NotificationContext.jsx
same  00e963b701  client/src/components/employees/CreditGuard.jsx
same  2a1f99e54c  client/src/components/employees/MonthlyCreditsPanel.jsx
same  84b7dd4b21  client/src/pages/Employees.jsx
same  f61723e788  client/src/pages/Leaves.jsx
same  d1a6a4dea0  client/src/pages/Settings.jsx
```

## 2. Every line added to existing server files

The complete server diff against `main`. Lines starting with `+` are new; there are no `-` lines.

```diff
--- a/server/routes/accrual.js
+++ b/server/routes/accrual.js
@@ -2,6 +2,7 @@ const express = require('express');
 const db = require('../db');
 const { MONTH_NAMES } = require('../constants');
 const { isClosedSql } = require('../helpers/closedMonth');
+const { assertRolloverYearAllowed } = require('../helpers/rolloverGuard');
 
 const router = express.Router();
 
@@ -88,6 +89,9 @@ router.post('/api/accrual/rollover', async (req, res) => {
     try {
         await connection.beginTransaction();
 
+        // 0. Only a finished year can be rolled over (see helpers/rolloverGuard.js)
+        await assertRolloverYearAllowed(connection, from_year);
+
         // 1. Check if rollover already performed for this source year
         const [existing] = await connection.execute(
             'SELECT * FROM yearly_action_logs WHERE action_type = "ROLLOVER" AND year = ?',
--- a/server/routes/leaves.js
+++ b/server/routes/leaves.js
@@ -2,6 +2,7 @@ const express = require('express');
 const db = require('../db');
 const { balanceSnapshot, insertLedgerEntry } = require('../helpers/ledger');
 const { isClosedSql, assertMonthOpen } = require('../helpers/closedMonth');
+const { getRolloverStatus, rolloverRequiredMessage } = require('../helpers/rolloverGuard');
 const { LEAVE_TYPES, MONTH_NAMES } = require('../constants');
 const { LEAVE_BALANCE_FIELD, ledgerLeaveCode } = require('../helpers/leaveTypes');
 
@@ -79,6 +80,10 @@ router.post('/api/leaves/apply', async (req, res) => {
         const filing = await getFilingStatus(db);
         if (filing.closed) return res.status(400).json({ error: filing.message });
 
+        // Yearly rollover pending: refuse new filings until it is done (see helpers/rolloverGuard.js)
+        const rollover = await getRolloverStatus(db);
+        if (rollover.pending) return res.status(400).json({ error: rolloverRequiredMessage('Filing a leave', rollover.prevYear) });
+
         // Validation check for privileges
         const [balanceRows] = await db.execute('SELECT * FROM leave_balances WHERE employee_id = ?', [employee_id]);
         if (balanceRows.length === 0) return res.status(404).json({ error: 'Employee balance not found' });
--- a/server/routes/monetization.js
+++ b/server/routes/monetization.js
@@ -1,6 +1,7 @@
 const express = require('express');
 const db = require('../db');
 const { balanceSnapshot, insertLedgerEntry } = require('../helpers/ledger');
+const { assertRolloverDone } = require('../helpers/rolloverGuard');
 
 const router = express.Router();
 
@@ -45,6 +46,9 @@ router.post('/api/monetization', async (req, res) => {
     try {
         await connection.beginTransaction();
 
+        // Yearly rollover pending: refuse until it is done (see helpers/rolloverGuard.js)
+        await assertRolloverDone(connection, 'Monetizing VL / SL');
+
         const [balRows] = await connection.execute(
             'SELECT * FROM leave_balances WHERE employee_id = ? FOR UPDATE',
             [employee_id]
--- a/server/routes/tardy.js
+++ b/server/routes/tardy.js
@@ -2,6 +2,7 @@ const express = require('express');
 const db = require('../db');
 const { balanceSnapshot, insertLedgerEntry } = require('../helpers/ledger');
 const { isClosedSql, assertMonthOpen } = require('../helpers/closedMonth');
+const { getRolloverStatus, rolloverRequiredMessage } = require('../helpers/rolloverGuard');
 
 const router = express.Router();
 
@@ -32,6 +33,13 @@ router.post('/api/tardy/deduct', async (req, res) => {
     try {
         await connection.beginTransaction();
 
+        // Yearly rollover pending: refuse new deductions until it is done (see helpers/rolloverGuard.js)
+        const rollover = await getRolloverStatus(connection);
+        if (rollover.pending) {
+            await connection.rollback();
+            return res.status(400).json({ error: rolloverRequiredMessage('Deducting for tardy', rollover.prevYear) });
+        }
+
         // 1. Validate employee balance
         const [balRows] = await connection.execute(
             'SELECT * FROM leave_balances WHERE employee_id = ? FOR UPDATE',
```

What each addition does:

| File | Added | Runs before | Effect |
|---|---|---|---|
| `leaves.js` `/api/leaves/apply` | rollover check | the existing privilege/Force Leave checks and insert | While pending: 400 "Rollover Required: Filing a leave …". Otherwise continues unchanged |
| `tardy.js` `/api/tardy/deduct` | rollover check | the existing balance read, split-pay math and ledger row | While pending: 400, transaction rolled back. Otherwise unchanged |
| `monetization.js` `/api/monetization` | rollover check | the existing balance checks, deduction and ledger row | While pending: 400 (existing error path). Otherwise unchanged |
| `accrual.js` `/api/accrual/rollover` | finished-year check | the existing "already completed" check and the rollover itself | Current or future year, or a year with no active employee yet: 400. Otherwise unchanged |

Approve, reject, undo, tardy undo/redo, credit generation, the audit, the leave card and the closed-month
lock are **not** touched.

## 3. Client changes (screen only)

| File | Change |
|---|---|
| `components/dashboard/RolloverReminder.jsx` + `.css` | New card; reads the audit the Dashboard already loads, makes no requests |
| `pages/Dashboard.jsx` | +17 lines: import, `<RolloverReminder />`, and a refresh of the existing `fetchAudit` on focus / every 10 minutes. Existing lines unchanged |
| `components/employees/EmployeeDetails.jsx` | Tardy and Monetize buttons copy the existing Encode pattern (`audit?.pendingRollover`) |
| `components/modals/RolloverModal.jsx` | `max` year, warning, Start disabled for a year that has not ended. The request and its handling are unchanged |

All client lines that were replaced (the only `-` lines in the whole change):

```diff
-            style={{ marginTop: '10px', padding: '10px' }}
-            onClick={() => setIsTardyModalOpen(true)}
-            title="Deduct Equivalent Day from VL"
-            style={{ marginTop: '10px', padding: '10px' }}
-            onClick={() => setIsMonetizeModalOpen(true)}
-            title="Monetize VL / SL credits"
-                  max="2100"
-              disabled={loading}
```

## 4. Behaviour proven by tests

See [TEST-REPORT.md](TEST-REPORT.md): API 42/42 on the real database (rolled back, database identical
afterwards), Force Leave regression unchanged, UI 25/25 with 0 browser errors and 0 save requests.
