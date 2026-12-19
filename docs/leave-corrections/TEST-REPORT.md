# Test report: leave corrections

**Feature:** [README.md](README.md) · **Branch:** `feature/leave-corrections` · **Date:** 2026-12-19

## Summary

| Test | Checks | Result |
|---|---|---|
| API end-to-end (`tests/corrections_api_test.js`) | 54 | **54 passed, 0 failed** |
| UI end-to-end in the real screens (`tests/corrections_ui_test.js`) | 21 | **21 passed, 0 failed** |
| Client build (`vite build`) | - | Passed |
| Server syntax (`node --check`) | all server files | Passed |
| Core files byte-identical | 81 of 90 tracked files; every protected server file | Passed, see [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) |

## How the tests run

- The **real** `server/index.js` runs inside the test, against the **real** `elrms_test` database.
- All database work goes through **one transaction that is always rolled back** at the end. A fingerprint
  of the database (row counts, balance sums, last ids, hashes of every leave and tardy row) is compared
  before and after: **identical** in every run.
- The test server listens on **port 5001**. In the UI test, headless Chrome opens the real app screens
  (Vite) and its API calls are redirected to 5001, so the admin's running app on 5000 was not touched.
- Test records (one pending leave, one approved leave, one tardy deduction, one monetization, plus
  closed-month records) are created by the core endpoints inside the transaction, then rolled back.
- Database state during the run: latest closed month **11/2026**; yearly rollover not pending.

## What is proven

| Area | Proof |
|---|---|
| Same math as doing it by hand | Approved Sick Leave 3 days edited to Force Leave 1 day: SL back to start, FL −1 and VL −1 (Force Leave rule), ledger `UNDO → LEAVE → FL_VL`. Tardy 0.5 → 0.25: VL exactly −0.25 overall, ledger `UNDO → TARDY`. Monetization VL 1/SL 1 → VL 2: final VL −2, SL unchanged |
| Only the core actions move balances | The UI test records the exact requests: approved leave `undo → details → approve`; tardy `undo → details → redo`; monetization `reverse → monetize`. Pending edit: balances and ledger unchanged |
| Failure puts the original back | Approved leave edited to 6 days of Force Leave (limit 5): refused, original details saved again, leave **approved again**, balances unchanged, message "… Nothing was changed: the original leave was approved again." Monetization with too many days: refused **before** anything changes |
| Locks | Closed month (leave, tardy, monetization) → "Edit Locked"; rollover pending → "Rollover Required"; rejected leave, approved leave without undo, deducted tardy, already-corrected monetization → refused; no login → 401 |
| Validation (same as filing) | Date To before Date From, 0 days, unknown type, privilege balance, badly formatted date → 400 (not 500) |
| Screens | Edit buttons only where allowed (none on closed-month, rejected, undone rows); forms open filled in with "Edit …" titles; Monetizations list with "Corrected" state; leave card shows the correction rows; no browser errors |

## Bug found and fixed during testing

The first UI run found that when an approved-leave edit failed, putting the original back sent the leave's
dates as the API returns them (`2026-12-20T16:00:00.000Z`) instead of `2026-12-21`. MySQL refused them,
so the leave stayed in Pending with an error message (nothing lost, but not restored).
Fix: `utils/corrections.js` sends dates as `YYYY-MM-DD` (existing `toDateInputValue` helper), and the
details endpoint now answers 400 "Dates must be in YYYY-MM-DD form." for such input. Both are covered by
tests ("failed edit: … original leave approved again", "validation: ISO timestamp date -> 400").

## API test: all checks

- PASS: auth: PUT /leaves/1/details without token -> 401
- PASS: auth: PUT /tardy/1/details without token -> 401
- PASS: auth: GET /monetization without token -> 401
- PASS: auth: POST /monetization/1/reverse without token -> 401
- PASS: pending edit -> 200
- PASS: pending edit: row updated, status/employee unchanged
- PASS: pending edit: balances unchanged, no ledger row
- PASS: validation: date_to < date_from -> 400
- PASS: validation: 0 days -> 400
- PASS: validation: unknown leave type -> 400
- PASS: validation: privilege over balance -> 400
- PASS: validation: ISO timestamp date -> 400 (not 500)
- PASS: missing application -> 404
- PASS: failed validations left the row as it was
- PASS: approve (core) -> 200
- PASS: approve: SL -3
- PASS: details on an APPROVED leave -> 400 (must undo first)
- PASS: edit flow 1/3: core undo -> 200
- PASS: edit flow 2/3: details -> 200
- PASS: edit flow 3/3: core approve -> 200
- PASS: edited leave: SL back to start, FL -1, VL -1 (FL also deducts VL)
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
- PASS: tardy ledger: UNDO then TARDY
- PASS: closed month: tardy details -> 400 Locked
- PASS: monetize VL1/SL1 (core) -> 200
- PASS: GET /monetization lists it (vl 1, sl 1, open, not corrected)
- PASS: reverse with new VL > available -> 400, nothing changed
- PASS: reverse with 0/0 -> 400
- PASS: reverse -> 200 restored {vl:1, sl:1}
- PASS: reverse: VL and SL back to before the monetization
- PASS: reverse: MONETIZE_CORRECTED ledger row with ref
- PASS: re-monetize VL2 (core) -> 200
- PASS: final: VL = before - 2, SL = before
- PASS: list: old one corrected, new one not
- PASS: reverse an already corrected one -> 400
- PASS: reverse a non-MONETIZED ledger row -> 400 not found
- PASS: leave card shows the correction row
- PASS: list: closed-month monetization has is_closed
- PASS: closed month: reverse -> 400 Locked
- PASS: rollover pending: leave edit -> 400 Rollover Required
- PASS: rollover pending: monetization reverse -> 400 Rollover Required
- PASS: database unchanged after rollback (fingerprint)

**Result: 54 passed, 0 failed**

## UI test: all checks

- PASS: Approval Queue has the new Monetizations list
- PASS: Edit shows on open pending / approved / deducted / monetization; not on closed-month, rejected or undone rows
- PASS: pending Edit opens "Edit Leave Application" filled in
- PASS: pending saved: reason changed, still pending, balances unchanged
- PASS: approved Edit explains undo + approve again
- PASS: approved saved as Sick Leave: approved again, VL +2, SL -2
- PASS: approved edit used the core actions in order
- PASS: failed edit: error shown, original leave approved again, balances as before
- PASS: failed edit calls: undo, details (refused), details (original), approve
- PASS: tardy Edit opens "Edit Tardy Deduction" filled in, VL shown includes the 0.5
- PASS: tardy saved: 0.25 deducted, VL +0.25
- PASS: tardy edit used undo -> details -> redo
- PASS: monetization Edit opens "Edit Monetization" filled in
- PASS: monetization saved: VL -1 more, SL +1 back
- PASS: monetization edit used reverse -> monetize
- PASS: list: old one shows "Corrected" (no Edit), new one VL 2 / SL 0 has Edit
- PASS: leave card shows the correction rows
- PASS: every API call reached the test server (none went to your running app)
- PASS: only the expected refused call failed (Force Leave 6 days -> 400)
- PASS: no browser errors
- PASS: ROLLBACK: database identical to before the test

**Result: 21 passed, 0 failed**
