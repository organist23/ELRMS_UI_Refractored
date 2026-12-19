# Correction history (`correction_log`)

**Branch:** `feature/correction-log` (built on `feature/leave-corrections`) · **Baseline:** `main` at `a6cdbbf`
**Related:** [TEST-REPORT.md](TEST-REPORT.md) (all tests and results), [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) (proof that the leave, tardy, monetization, ledger and leave card logic did not change), [../leave-corrections/README.md](../leave-corrections/README.md) (the Edit feature this builds on)

## The gap it closes

The **ledger** keeps every balance change forever (rows are only added). But the **details** of a leave
(type, dates, days, reason) and of a tardy deduction (days, period, remarks) live in
`leave_applications` and `tardy_deductions`, and **Edit overwrote them**. After an edit the system could
not show what was originally filed.

Example: filed "Vacation Leave, Dec 21–22, 2 days, Family trip", edited to "Sick Leave, Dec 21, 1 day,
Fever". Before this change only the edited version was kept.

## What the admin sees

| Where | What |
|---|---|
| Edit forms (Edit Leave Application / Edit Tardy Deduction / Edit Monetization) | New optional field **Reason for Correction** (up to 500 characters). Shown only in edit mode; the normal Encode / Deduct / Monetize forms are unchanged |
| Approval Queue lists | A **History (n)** link beside the buttons on every record that was corrected (also on closed-month and "Corrected" rows, so the history stays visible after the month closes) |
| History window | Every saved correction, oldest first: date and time, **by** (the logged-in admin), what the record was when edited (Pending Approval / Approved / Deducted), each changed value as ~~old~~ → **new**, and the reason |

## How it works

### New table (only additions, no existing table changed)

```sql
CREATE TABLE correction_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    record_type VARCHAR(20) NOT NULL,      -- LEAVE / TARDY / MONETIZATION
    record_id INT NOT NULL,                -- leave_applications.id / tardy_deductions.id / ledger.id
    employee_id VARCHAR(50) NOT NULL,
    before_data TEXT NOT NULL,             -- old values (JSON)
    after_data TEXT NOT NULL,              -- new values (JSON)
    note TEXT NULL,                        -- optional reason for the correction
    changed_by VARCHAR(50) NULL,           -- logged-in admin
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY correction_record (record_type, record_id)
);
```

- **Created automatically** when the server starts (`server/helpers/migrations.js`, same mechanism as the
  earlier `tardy_deductions.deducted_with_pay` column). Every installed device gets it on its next start;
  starting again does nothing. Fresh installs get it from `server/schema.sql`.
- **No foreign key** on `employee_id`, on purpose: an audit record should stay even if an employee is deleted.
- The app **only adds rows**. There is no endpoint that edits or deletes them.
- Included automatically in **Settings → Backup** (the backup dumps every table).

### What is written, and when

| Edit | Row written | Written together with (same transaction) |
|---|---|---|
| Pending leave saved | `LEAVE`: old → new type, dates, days, inclusive dates, reason; status `Pending Approval` | the `leave_applications` update |
| Approved leave saved | `LEAVE`, status `Approved` (the details step between the core Undo Approval and Approve) | the `leave_applications` update |
| Tardy saved | `TARDY`: old → new equivalent day, period, remarks; status `Deducted` | the `tardy_deductions` update |
| Monetization saved | `MONETIZATION`: old → new VL days, SL days, period; on the **old** monetization (the "Corrected" row) | the balance give-back and its `MONETIZE_CORRECTED` ledger row |

- Because the change and its history row are in **one transaction**, there can be no change without a
  history row, and no history row for a change that did not happen. A refused edit (closed month, not
  enough credits, bad input) writes nothing.
- **Failed edits stay truthful.** If an approved-leave or tardy edit saves the new details but the core
  Approve / Redo then fails, the app puts the original details back, which adds a second row
  ("Original values put back: <reason>"). If the new details were refused, nothing was saved and nothing
  is logged. If a monetization's new values cannot be recorded, the app records the original values again
  and adds a row "Not applied: <reason>. The original values were recorded again."
  *Updated (code-review fixes):* refused values are now caught by a check before Undo, "Not applied" is
  only accepted right after the original was recorded again, and History is matched by employee too.
  See [../corrections-review-fixes/README.md](../corrections-review-fixes/README.md).
- `changed_by` comes from the login session on the server (`req.adminUser`), not from the screen.

### Endpoints (all need login)

| Endpoint | Use |
|---|---|
| `GET /api/corrections/summary` | Which records have a history and how many edits (for the History links) |
| `GET /api/corrections/:type/:id` | The history of one record (`LEAVE`, `TARDY`, `MONETIZATION`), oldest first |
| `POST /api/corrections/monetization/:id/not-applied` | Adds the "Not applied" row described above; only for a monetization that already has a history |
| `PUT /api/leaves/:id/details`, `PUT /api/tardy/:id/details`, `POST /api/monetization/:id/reverse` | Unchanged behaviour (from the Edit feature); now also accept `correction_note` (optional) and `edit_context`, and write the history row |

### Files

| File | Change |
|---|---|
| `server/helpers/migrations.js` | **+26 lines, 0 removed**: `tableExists()` and the "create correction_log if missing" step |
| `server/schema.sql` | **+14 lines, 0 removed**: section 10, the same table |
| `server/routes/corrections.js` | History writing (in the existing transactions) and the 3 endpoints above |
| `client/src/utils/corrections.js` | Sends the reason and context; logs a not-applied monetization; restores details only if they were saved |
| `client/src/components/leaves/CorrectionHistoryModal.jsx`, `HistoryButton.jsx` (new) | History window and link |
| `client/src/components/leaves/PendingTable.jsx`, `HistoryTable.jsx`, `TardyTable.jsx`, `MonetizationTable.jsx` | History link in the action cell |
| `client/src/components/modals/EncodeLeaveModal.jsx`, `EquivalentDayModal.jsx`, `MonetizeModal.jsx` | Reason for Correction field (edit mode only) |
| `client/src/pages/Leaves.jsx`, `pages/approvalQueue.css` | Loads the summary, opens the window; styles (scoped to the Approval Queue) |

## Not covered

- Edits made **before** this was installed have no history (there was nothing to copy from).
- Approve / Reject / Undo / Tardy deduct / Monetize **themselves** are not copied here: they are already
  recorded in the ledger, as before.

## Database steps taken (real database `elrms_test`, 2026-12-19)

1. **Backup first:** full `mysqldump` to `Downloads\elrms_backup_before_correction_log_2026-12-19.sql`
   (811 KB, 9 tables, "Dump completed"). Not committed: it contains personal data.
   To restore: import it with MySQL. It recreates the 9 original tables as they were; `correction_log`
   is not in that file, so it would stay (drop it by hand if a full return to before is wanted).
2. Migration proven on two **scratch databases** first (old schema + migration, and fresh schema.sql), then dropped.
3. App restarted: the server log shows `[Migration] Created correction_log`.
4. `CHECKSUM TABLE` + row count of all 9 existing tables before and after: **identical** (see TEST-REPORT).

## Tests

| Script | What | Result |
|---|---|---|
| `tests/migration_test.js` | Migration on scratch databases (the real database is not touched) | 10 / 10 |
| `tests/correction_log_api_test.js` | Real server + real database in a rolled-back transaction: core flows, Edit, history rows | 70 / 70 |
| `tests/correction_log_ui_test.js` | Real screens in Chrome, same rolled-back transaction | 32 / 32 |
| `tests/table_checksums.js` | Read-only: checksum and row count of every table | before = after |

The API and UI tests stop with "ABORT" if `correction_log` does not exist yet, because creating a table
inside the test would commit its transaction. Start the app once first so the migration creates it.

## Rollback

Revert the commit. The table can stay (nothing else reads it). To remove it as well:
`DROP TABLE correction_log;` (back up first if its history should be kept).
