# Test report: correction history

**Feature:** [README.md](README.md) · **Branch:** `feature/correction-log` · **Date:** 2026-12-19

## Summary

| Test | Checks | Result |
|---|---|---|
| Migration on scratch databases (`tests/migration_test.js`) | 10 | **10 passed, 0 failed** |
| Real migration on `elrms_test`: every existing table, checksum + rows before vs after | 9 tables | **all identical**, only `correction_log` added |
| API end-to-end (`tests/correction_log_api_test.js`) | 70 | **70 passed, 0 failed** |
| UI end-to-end in the real screens (`tests/correction_log_ui_test.js`) | 32 | **32 passed, 0 failed** |
| Client build (`vite build`) | - | Passed |
| Server syntax (`node --check`, every server file) | 22 files | Passed |
| Protected core files byte-identical to `main` | see [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) | Passed |

## How the tests run

- **Backup first:** full `mysqldump` of `elrms_test` before any change (see README).
- **Migration test:** creates two scratch databases (`elrms_scratch_migration_a`, `_b`), loads the old
  `schema.sql` from `main` into one and the new `schema.sql` into the other, runs the real
  `runMigrations()`, compares the tables column by column, then drops both. It also checks that the real
  database's table list did not change during the test.
- **Real migration:** the app was restarted; the server log shows `[Migration] Created correction_log`.
  `CHECKSUM TABLE` and row counts of every table were taken before and after (`tests/table_checksums.js`).
- **API and UI tests:** the real `server/index.js` against the real database, inside **one transaction
  that is always rolled back** (the database fingerprint, now including `correction_log`, is identical
  before and after every run). Test server on port 5001; the browser's API calls are redirected there,
  so the running app on 5000 is not touched. The tests refuse to run if `correction_log` is missing,
  because a `CREATE TABLE` would commit the test transaction.
- Database state during the run: latest closed month 11/2026; yearly rollover not pending.

## Real migration: existing tables before and after

```
accrual_logs             same {"rows":7,"checksum":3304772295}
admin_users              same {"rows":1,"checksum":3806399603}
employees                same {"rows":188,"checksum":2972025848}
leave_applications       same {"rows":872,"checksum":176172373}
leave_balances           same {"rows":187,"checksum":4107298325}
ledger                   same {"rows":2826,"checksum":198786341}
tardy_deductions         same {"rows":234,"checksum":2817876251}
yearly_action_logs       same {"rows":0,"checksum":0}
yearly_credits_archive   same {"rows":0,"checksum":0}
correction_log           NEW {"rows":0,"checksum":0}
```

`same` = identical row count and `CHECKSUM TABLE` value. Only `correction_log` is new (empty).

## What is proven

| Area | Proof |
|---|---|
| Core math unchanged | The same exact-amount checks as the Edit feature still pass: Sick Leave 3 → Force Leave 1 gives SL back, FL −1, VL −1, ledger `UNDO → LEAVE → FL_VL`; tardy 0.5 → 0.25 gives VL −0.25 overall; monetization VL 1/SL 1 → VL 2 gives VL −2, SL unchanged |
| History content | Exact old and new values for each record type, status when edited (Pending Approval / Approved / Deducted), reason trimmed, blank reason stored as NULL (no reason), reason cut at 500 characters, `changed_by` = the logged-in admin |
| Same transaction | Refused edits and refused monetization reversals write **no** history row |
| Only added, never changed | Earlier history rows are byte-identical after later edits; no endpoint edits or deletes them |
| Failed edits | A refused approved-leave edit makes no history row (nothing was saved) and the leave is approved again; a monetization that could not be recorded gets a "Not applied" row |
| Screens | Reason field only in edit forms; History (n) links only on corrected records and on the same line as the buttons; History window shows old → new, who, when, reason |
| Security | All 3 new endpoints answer 401 without login |

## Migration test: all checks

- PASS: new schema.sql = main schema.sql + added lines only (all 149 old lines unchanged, 14 added)
- PASS: A: old schema has no correction_log
- PASS: A: migration created correction_log and nothing else
- PASS: A: running the migration again changes nothing
- PASS: A: table accepts a row; changed_at filled automatically
- PASS: B: new schema.sql creates correction_log
- PASS: B: migration on a fresh install changes nothing
- PASS: C: table from the migration == table from schema.sql (every column, type, default, key)
- PASS: C: every other table is identical in both (no existing table changed)
- PASS: elrms_test: not touched by this test (same table list)

**Result: 10 passed, 0 failed**

## API test: all checks

- PASS: auth: PUT /leaves/1/details without token -> 401
- PASS: auth: PUT /tardy/1/details without token -> 401
- PASS: auth: GET /monetization without token -> 401
- PASS: auth: POST /monetization/1/reverse without token -> 401
- PASS: auth: GET /corrections/summary without token -> 401
- PASS: auth: GET /corrections/LEAVE/1 without token -> 401
- PASS: auth: POST /corrections/monetization/1/not-applied without token -> 401
- PASS: pending edit -> 200
- PASS: history: 1 row with old -> new details, trimmed reason, admin, status Pending Approval
- PASS: pending edit: row updated, status/employee unchanged
- PASS: pending edit: balances unchanged, no ledger row
- PASS: validation: date_to < date_from -> 400
- PASS: validation: 0 days -> 400
- PASS: validation: unknown leave type -> 400
- PASS: validation: privilege over balance -> 400
- PASS: validation: ISO timestamp date -> 400 (not 500)
- PASS: missing application -> 404
- PASS: failed validations left the row as it was
- PASS: history: refused edits wrote no history row
- PASS: approve (core) -> 200
- PASS: approve: SL -3
- PASS: details on an APPROVED leave -> 400 (must undo first)
- PASS: edit flow 1/3: core undo -> 200
- PASS: edit flow 2/3: details -> 200
- PASS: edit flow 3/3: core approve -> 200
- PASS: edited leave: SL back to start, FL -1, VL -1 (FL also deducts VL)
- PASS: history: 2nd row says "edited while Approved", Sick Leave 3 -> Force Leave 1, blank reason stored as NULL
- PASS: ledger: UNDO, LEAVE, FL_VL rows
- PASS: leave card 200 and shows the re-approved FL row
- PASS: reject (core) -> 200
- PASS: details on a REJECTED leave -> 400
- PASS: closed month: pending leave edit -> 400 Locked
- PASS: tardy deduct (core) -> 200
- PASS: tardy details while Deducted -> 400
- PASS: tardy edit 1/3: core undo -> 200
- PASS: tardy validation: 0 days -> 400
- PASS: tardy validation: empty period -> 400
- PASS: tardy edit 2/3: details -> 200
- PASS: tardy edit 3/3: core redo -> 200
- PASS: tardy: row = 0.25 / new period / Deducted, VL = before - 0.25
- PASS: history: tardy 0.5 / DECEMBER 2026 / late -> 0.25 / DEC 1-15, 2026 / corrected, edited while Deducted
- PASS: tardy ledger: UNDO then TARDY
- PASS: closed month: tardy details -> 400 Locked
- PASS: monetize VL1/SL1 (core) -> 200
- PASS: GET /monetization lists it (vl 1, sl 1, open, not corrected)
- PASS: reverse with new VL > available -> 400, nothing changed
- PASS: reverse with 0/0 -> 400
- PASS: history: refused reversals wrote no history row (same transaction rolled back)
- PASS: reverse -> 200 restored {vl:1, sl:1}
- PASS: reverse: VL and SL back to before the monetization
- PASS: reverse: MONETIZE_CORRECTED ledger row with ref
- PASS: re-monetize VL2 (core) -> 200
- PASS: history: monetization VL 1 / SL 1 -> VL 2 / SL 0, period kept, reason saved
- PASS: final: VL = before - 2, SL = before
- PASS: list: old one corrected, new one not
- PASS: reverse an already corrected one -> 400
- PASS: reverse a non-MONETIZED ledger row -> 400 not found
- PASS: GET /corrections/summary counts edits per record
- PASS: GET /corrections/LEAVE/:id returns the history oldest first with parsed values
- PASS: GET /corrections with an unknown type -> 400
- PASS: not-applied for a monetization with no history -> 404
- PASS: not-applied appends a row: new -> original values, with the reason
- PASS: a reason longer than 500 characters is cut to 500
- PASS: history rows are only added: none of the earlier rows changed
- PASS: leave card shows the correction row
- PASS: list: closed-month monetization has is_closed
- PASS: closed month: reverse -> 400 Locked
- PASS: rollover pending: leave edit -> 400 Rollover Required
- PASS: rollover pending: monetization reverse -> 400 Rollover Required
- PASS: database unchanged after rollback (fingerprint)

**Result: 70 passed, 0 failed**

## UI test: all checks

- PASS: Approval Queue has the new Monetizations list
- PASS: no History links before any correction
- PASS: Edit shows on open pending / approved / deducted / monetization; not on closed-month, rejected or undone rows
- PASS: pending Edit opens "Edit Leave Application" filled in
- PASS: edit form has the optional "Reason for Correction" field
- PASS: pending saved: reason changed, still pending, balances unchanged
- PASS: History (1) link appears on the edited pending leave
- PASS: History window: old -> new reason, by admin, edited while Pending Approval, the reason given
- PASS: approved Edit explains undo + approve again
- PASS: approved saved as Sick Leave: approved again, VL +2, SL -2
- PASS: approved edit used the core actions in order
- PASS: failed edit: error shown, original leave approved again, balances as before
- PASS: failed edit calls: undo, details (refused, nothing saved), approve
- PASS: approved leave: History (1), the refused edit added no history
- PASS: History window: Vacation Leave -> Sick Leave, edited while Approved
- PASS: tardy Edit opens "Edit Tardy Deduction" filled in, VL shown includes the 0.5
- PASS: tardy saved: 0.25 deducted, VL +0.25
- PASS: tardy edit used undo -> details -> redo
- PASS: tardy History: Equivalent day 0.5 -> 0.25, edited while Deducted, reason
- PASS: monetization Edit opens "Edit Monetization" filled in
- PASS: monetization saved: VL -1 more, SL +1 back
- PASS: monetization edit used reverse -> monetize
- PASS: list: old one shows "Corrected" (no Edit), new one VL 2 / SL 0 has Edit
- PASS: the corrected monetization row has History (1)
- PASS: monetization History: VL 1 -> 2, SL 1 -> 0, reason
- PASS: rows with a History link stay one line (link beside the buttons)
- PASS: database: 4 history rows (pending, approved, tardy, monetization), all by admin
- PASS: leave card shows the correction rows
- PASS: every API call reached the test server (none went to your running app)
- PASS: only the expected refused call failed (Force Leave 6 days -> 400)
- PASS: no browser errors
- PASS: ROLLBACK: database identical to before the test

**Result: 32 passed, 0 failed**
