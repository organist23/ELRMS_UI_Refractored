# Impact: check the credits when a leave is approved

**Baseline:** `e252b27`. From reading the code and read-only queries.

## Today
| Action | Credits checked? | Where |
|---|---|---|
| File | Yes | `server/routes/leaves.js:102` |
| Edit (check and save) | Yes | `server/routes/corrections.js:100`, used at 171 and 196 |
| Approve | **No**, splits into paid and unpaid | `server/routes/leaves.js:144-158` |

Filing does not count other pending leaves, so two leaves can both be filed with credits for only one.

## Directly changed
- `server/routes/leaveGuard.js`: the Approve handler. It already takes the per-employee lock before checking.
- `client/src/pages/Leaves.jsx`: `approvedNote`, text only.
- `docs/edit-approved-note/tests/note_ui_test.js` and its test report.

## Indirectly affected
- Approve button (`Leaves.jsx`): already shows the server's error message, so it needs no change.
- Automatic approvals in `client/src/utils/corrections.js` and `cancelLeave.js`: they do not send `manual: true`, so for a leave with recorded days they skip the check.

## Core contact: none
See `.feature-change/CORE-PROTECTED.md`. Core files are only read.

## Contracts at risk
- `POST /api/leaves/approve` can now answer 400 in one more case, in the same `{ error }` form.
- No schema, URL or stored value changes.

## Known limit
The credits are read just before the core Approve runs. A balance changed by something other than a leave action in that instant is not seen, and the core would then split the days as it does today.

## Data (read-only, 2026-12-21)
- 2 approved leaves of the checked types have days without pay (both Wellness Leave). They stay as they are.
- No pending leaves of these types, and no negative balances in them.
