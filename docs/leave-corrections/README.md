# Leave corrections: edit leaves, tardy deductions and monetizations

**Branch:** `feature/leave-corrections` · **Baseline:** `main` at `a6cdbbf`
**Related:** [TEST-REPORT.md](TEST-REPORT.md) (all tests and results), [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) (proof that the leave, tardy, monetization, ledger and leave card logic did not change)

## Why

Sometimes a recorded leave must be adjusted after the fact: the employee came back early, filed the wrong
type, or the tardy or monetized days were entered wrong. Before this change the admin had to undo the record
and encode it again by hand, and a monetization could not be corrected at all, except through a Manual
Balance Adjustment.

## What the admin sees

Everything is in the **Approval Queue**. Each list gets an **Edit** button that opens the form already
used to create the record, filled in with its current values:

| List | Edit opens | Edit is shown for | What Save does |
|---|---|---|---|
| Pending Requests | Encode Leave Application form ("Edit Leave Application") | Pending leaves from an open month | Saves the new details. No balance changes until the leave is approved |
| Processed Leaves | Encode Leave Application form ("Edit Leave Application") | **Approved** leaves from an open month | **Undo Approval → save the new details → Approve**, the same three actions the admin could do by hand |
| Tardy Deductions | Deduct Equivalent Day form ("Edit Tardy Deduction") | **Deducted** rows from an open month | **Undo Deduction → save the new details → Redo Deduction** |
| Monetizations (new list) | Monetize VL / SL form ("Edit Monetization") | Monetizations recorded in an open month and not corrected yet | **Give back the old VL/SL days → Monetize the new values** |

Not editable, by design:

- records from a **closed month** (monthly credits already generated). They show "Month closed", as the
  Approve / Undo buttons already did. Corrections there still go through Manual Balance Adjustment;
- **rejected** leaves, and **undone** tardy deductions (they keep their Redo button);
- a monetization that was **already corrected**: it shows "Corrected", and its newer record carries the Edit button.

A monetization's month is the month it was **recorded** (ledger date), which is the same rule the other records use.

Each form says what Save will do, and shows the balances the employee will have once the old record is
taken back (for example, editing an approved 2-day VL leave shows the VL including those 2 days). The
Reason / Remarks fields work as before and are optional.

The **Monetizations** list works like Tardy Deductions: 10 per page, filtered by the page's search box,
with the count always shown and the name opening the employee's leave card.

## Leave card

No change to the leave card was needed. Every correction is written to the ledger by the existing actions,
and the leave card is built from the ledger:

| Correction | Ledger / leave card rows |
|---|---|
| Approved leave | `UNDO APPROVAL: Restored …`, then the new `Leave Approved: …` (plus `FL - n` for Force Leave) |
| Tardy deduction | the Undo row, then the new Tardy row |
| Monetization | `MONETIZATION CORRECTED: Restored VL x / SL y (ref #id)` (shown as days earned back), then the new `Monetization - …` row |

## How it works (system)

Balances are changed **only by the existing core actions**. The new server code edits a record's details
while it is in a state the core already allows, lists monetizations, and reverses one monetization.

### New server endpoints: `server/routes/corrections.js`

| Endpoint | What it does | Checks |
|---|---|---|
| `PUT /api/leaves/:id/details` | Changes leave type, dates, number of days, inclusive dates and reason. Employee, status and filing date never change | Only `Pending Approval`; open month (`assertMonthOpen` on the filing date, the same lock as Approve/Reject); rollover done; same checks as filing (`/api/leaves/apply`): valid date range in `YYYY-MM-DD` form, days > 0, known leave type, privilege-leave balance, Force Leave needs enough VL |
| `PUT /api/tardy/:id/details` | Changes equivalent day, period and remarks | Only `Undone` (the middle step of Undo → edit → Redo); open month; days > 0; period required |
| `GET /api/monetization` | Lists every `MONETIZED` ledger row with its VL/SL days, `is_closed` (closed-month SQL used by the other lists) and `is_corrected` | Login required, like every API |
| `POST /api/monetization/:id/reverse` | Gives back exactly the VL/SL that monetization took and writes one `MONETIZE_CORRECTED` ledger row with the 9-balance snapshot (`insertLedgerEntry` + `balanceSnapshot`, the existing ledger writer) | One transaction with row locks; open month (ledger date); rollover done; not already corrected; **checks first that the new values will fit** (new VL ≤ VL after giving back, same for SL), so a refused edit changes nothing |

Mounted with one line in `server/index.js`: `app.use(require('./routes/corrections'));`.

### Client: `client/src/utils/corrections.js`

Runs the steps in order, using the existing endpoints:

```
Pending leave  : PUT /leaves/:id/details
Approved leave : POST /leaves/undo  -> PUT /leaves/:id/details -> POST /leaves/approve
Tardy          : POST /tardy/undo   -> PUT /tardy/:id/details  -> POST /tardy/redo
Monetization   : POST /monetization/:id/reverse                -> POST /monetization
```

**If a later step fails, the original is put back** with the same core actions. For example, if the new
values of an approved leave are refused (Force Leave over 5 days), the original details are saved again
and the leave is approved again; the admin sees the server's reason plus "Nothing was changed: the
original leave was approved again."

> **Updated (code-review fixes):** new values are now checked **before** Undo
> (`POST /leaves/:id/details/check`, `POST /tardy/:id/details/check`), so refused values change nothing
> and no Undo is run. See [../corrections-review-fixes/README.md](../corrections-review-fixes/README.md).

**Known limit:** the steps are separate requests, not one database transaction. If the app or PC stops
between two steps (power loss), an approved leave can be left in **Pending Requests**, or a tardy left
**Undone**, or a monetization left reversed. Nothing is lost: the record is visible in its list and can be
approved / redone / monetized again. If even putting the original back fails, the message says where the
record now is.

### Changed client files

| File | Change |
|---|---|
| `components/modals/EncodeLeaveModal.jsx`, `EquivalentDayModal.jsx`, `MonetizeModal.jsx` | Optional `edit` prop: start values, title "Edit …", info note, "Save Changes" calls the edit flow. Without `edit` the forms behave exactly as before |
| `components/leaves/PendingTable.jsx`, `HistoryTable.jsx`, `TardyTable.jsx` | Edit button next to the existing buttons (only where those buttons are shown) |
| `components/leaves/MonetizationTable.jsx` (new), `EditButton.jsx` (new) | Monetizations list; shared Edit button |
| `pages/Leaves.jsx` | Loads monetizations, opens the edit forms with the live employee record |
| `pages/approvalQueue.css` | Edit button style (scoped to the Approval Queue) |

No database schema change, no migration, no new dependency.

## Tests

- `tests/corrections_api_test.js`: 54 API checks
- `tests/corrections_ui_test.js`: 21 checks in the real screens

Both run the real server against the real database **inside one transaction that is always rolled back**,
on port 5001 so a running app on 5000 is not touched. Run from this folder:

```
node tests/corrections_api_test.js
node tests/corrections_ui_test.js <folder for screenshots>
```

The UI test needs the Vite dev server (`npm run dev` in `client`) and Google Chrome. See [TEST-REPORT.md](TEST-REPORT.md).

## Rollback

Revert the feature commit(s). There is no data migration. Correction rows already written stay valid
ledger rows (`MONETIZE_CORRECTED` is shown on the leave card from the balance snapshot, like any other row).
