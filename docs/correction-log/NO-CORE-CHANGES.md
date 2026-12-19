# Proof: existing core logic was not changed

**Feature:** [README.md](README.md) · **Branch:** `feature/correction-log` · **Baseline:** `main` at `a6cdbbf`

The correction history is written **next to** the core. No calculation, lock or ledger rule was touched.
The two protected files that had to change, `migrations.js` and `schema.sql` (approved for this
feature), only received **added lines**, and the database migration was shown to leave every existing
table byte-identical.

## Summary

| Check | Result |
|---|---|
| Tracked files on `main` (outside `docs/`) | 90; **79 byte-identical** on this branch |
| Leave, tardy, monetization, accrual, rollover, ledger, leave card, auth logic | **All byte-identical** to `main` (section 1) |
| `server/helpers/migrations.js` | **+26, −0**: one new helper `tableExists()` and one new "create if missing" step; the existing step is untouched (section 2) |
| `server/schema.sql` | **+14, −0**: section 10 added at the end; all 149 old lines unchanged (checked by `tests/migration_test.js`) |
| `server/index.js` | **+1, −0** (route mount, from the Edit feature) |
| Existing database tables | No column, index or row changed: checksums and row counts identical before/after the real migration (TEST-REPORT) |
| Existing API endpoints | None changed or removed |
| Leave card | Unchanged (`helpers/leaveCard.js`, `routes/leaveCard.js`, `pages/LeaveCardReport.jsx` byte-identical) |
| New dependencies | None |

## 1. Protected core files, byte-identical to `main`

```
same  7c5c35ec02  server/routes/leaves.js
same  fe07527270  server/routes/tardy.js
same  ea7b030d74  server/routes/monetization.js
same  bae683b1c3  server/routes/accrual.js
same  019d26d627  server/routes/employees.js
same  07fbe45594  server/routes/leaveCard.js
same  8f8ec5db55  server/routes/ledger.js
same  763bb42422  server/routes/system.js
same  54241c1b6a  server/routes/auth.js
same  a7d0a0a442  server/routes/stats.js
same  a46010c920  server/helpers/leaveCard.js
same  c947bd7c5d  server/helpers/ledger.js
same  584aa118cc  server/helpers/closedMonth.js
same  0df619c9fa  server/helpers/rolloverGuard.js
same  a5f1ba25d9  server/helpers/leaveTypes.js
same  cbd14b0406  server/helpers/auth.js
same  82add05d8a  server/constants.js
same  1d799a1be2  server/db.js
same  03d46287cc  client/src/utils/api.js
same  591ff1bd2c  client/src/utils/dateInput.js
same  713360b98d  client/src/utils/leaveDays.js
same  6fca02a2c5  client/src/App.jsx
same  c001ade0bb  client/src/context/NotificationContext.jsx
same  64b209556c  client/src/pages/LeaveCardReport.jsx
```

## 2. Every line added to protected files

### `server/helpers/migrations.js` (+26, −0)

```diff
@@ -9,6 +9,14 @@ async function columnExists(db, table, column) {
     return rows[0].n > 0;
 }
 
+async function tableExists(db, table) {
+    const [rows] = await db.execute(
+        'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
+        [table]
+    );
+    return rows[0].n > 0;
+}
+
 async function runMigrations(db) {
     // 2026-11: remember how much of a tardy deduction was actually taken from VL, so Undo gives back
     // exactly that amount (when VL was too low, the rest was without pay and never deducted).
@@ -16,6 +24,24 @@ async function runMigrations(db) {
         await db.execute('ALTER TABLE tardy_deductions ADD COLUMN deducted_with_pay DECIMAL(10,3) NULL DEFAULT NULL AFTER equivalent_day');
         console.log('[Migration] Added tardy_deductions.deducted_with_pay');
     }
+
+    // 2026-12: history of corrections (Edit in the Approval Queue). New table only; rows are only ever
+    // added. Keeps the old and new details of each edited leave, tardy deduction or monetization.
+    if (!(await tableExists(db, 'correction_log'))) {
+        await db.execute(`CREATE TABLE IF NOT EXISTS correction_log (
+            id INT AUTO_INCREMENT PRIMARY KEY,
+            record_type VARCHAR(20) NOT NULL,
+            record_id INT NOT NULL,
+            employee_id VARCHAR(50) NOT NULL,
+            before_data TEXT NOT NULL,
+            after_data TEXT NOT NULL,
+            note TEXT NULL,
+            changed_by VARCHAR(50) NULL,
+            changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
+            KEY correction_record (record_type, record_id)
+        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
+        console.log('[Migration] Created correction_log');
+    }
 }
 
 module.exports = { runMigrations };
```

### `server/schema.sql` (+14, −0)

```diff
@@ -146,3 +146,17 @@ CREATE TABLE tardy_deductions (
     status VARCHAR(20) DEFAULT 'DEDUCTED', -- the app always writes 'Deducted' or 'Undone'
     FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
+
+-- 10. Correction Log (history of edits made from the Approval Queue; rows are only ever added)
+CREATE TABLE correction_log (
+    id INT AUTO_INCREMENT PRIMARY KEY,
+    record_type VARCHAR(20) NOT NULL,      -- LEAVE / TARDY / MONETIZATION
+    record_id INT NOT NULL,                -- leave_applications.id / tardy_deductions.id / ledger.id
+    employee_id VARCHAR(50) NOT NULL,
+    before_data TEXT NOT NULL,             -- old values (JSON)
+    after_data TEXT NOT NULL,              -- new values (JSON)
+    note TEXT NULL,                        -- optional reason for the correction
+    changed_by VARCHAR(50) NULL,           -- logged-in admin
+    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
+    KEY correction_record (record_type, record_id)
+) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `server/index.js` (+1, −0, from the Edit feature)

```diff
 app.use(require('./routes/monetization'));
+app.use(require('./routes/corrections'));
 app.use(require('./routes/system'));
```

## 3. Lines edited (not only added) compared with `feature/leave-corrections`

All in files of the correction features (not core):

| File | What changed |
|---|---|
| `PendingTable` / `HistoryTable` / `TardyTable` / `MonetizationTable` | Component signature: `+ historyCount, onHistory` (optional props) |
| `EncodeLeaveModal` / `EquivalentDayModal` / `MonetizeModal` | The edit-mode `edit.onSave(...)` call also passes `correction_note`. The normal Encode / Deduct / Monetize path is not touched |
| `pages/Leaves.jsx` | Import line: `+ fetchCorrectionSummary` |
| `utils/corrections.js` | The calls also send `edit_context` / `correction_note`; the original details are written back only if the new ones were saved |
| `server/routes/corrections.js` | The two details `UPDATE`s now run in a transaction together with the history `INSERT` (same SQL, same `WHERE`); errors keep their 400 status |

## 4. Behaviour checks of the unchanged core

The API test calls the unchanged core actions and checks exact amounts: approve SL 3 → SL −3;
Force Leave → FL −1 and VL −1 with an `FL_VL` row; undo restores with an `UNDO` row; tardy redo → VL
−0.25 with a `TARDY` row; monetize VL 2 → VL −2. All passed (see [TEST-REPORT.md](TEST-REPORT.md)).

## 5. All tracked files byte-identical to `main`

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
```

## 6. Changed and new files compared with `main`

```
 client/src/components/leaves/EditButton.jsx        |  18 ++
 client/src/components/leaves/HistoryTable.jsx      |   8 +-
 client/src/components/leaves/MonetizationTable.jsx |  77 +++++
 client/src/components/leaves/PendingTable.jsx      |   6 +-
 client/src/components/leaves/TardyTable.jsx        |   8 +-
 client/src/components/modals/EncodeLeaveModal.jsx  |  53 +++-
 .../src/components/modals/EquivalentDayModal.jsx   |  57 +++-
 client/src/components/modals/MonetizeModal.jsx     |  60 +++-
 client/src/pages/Leaves.jsx                        | 164 ++++++++++
 client/src/pages/approvalQueue.css                 | 106 +++++++
 client/src/utils/corrections.js                    | 105 +++++++
 server/helpers/migrations.js                       |  26 ++
 server/index.js                                    |   1 +
 server/routes/corrections.js                       | 341 +++++++++++++++++++++
 server/schema.sql                                  |  14 +
 15 files changed, 1022 insertions(+), 22 deletions(-)
new: server/routes/corrections.js, client/src/utils/corrections.js,
     client/src/components/leaves/{MonetizationTable,EditButton,CorrectionHistoryModal,HistoryButton}.jsx
```
