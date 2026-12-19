# Test report: code-review fixes

**Fixes:** [README.md](README.md) · **Date:** 2026-12-19 · **Branch:** `fix/corrections-review`

## How the tests run

- The real server (`server/index.js`) runs inside the test on port **5001**, so the running app on 5000 is untouched.
- It uses the **real database** inside **one transaction that is always rolled back**. Every script ends by
  checking a fingerprint (row counts, balance sums, max ids, hashes of leave/tardy rows, history count)
  taken before the test: it must be identical.
- The UI tests drive the real app screens (Vite on 5173) in headless Chrome, with API calls redirected to 5001.
- A fake server clock (next January) is used for the rollover-pending checks.

## Results

| Script | Result |
|---|---|
| `tests/review_fixes_api_test.js` (new) | **45 passed, 0 failed**, database unchanged |
| `tests/review_fixes_ui_test.js` (new) | **39 passed, 0 failed**, database unchanged |
| `../leave-corrections/tests/corrections_api_test.js` (updated) | **54 passed, 0 failed** |
| `../correction-log/tests/correction_log_api_test.js` (updated) | **70 passed, 0 failed** |
| `../correction-log/tests/correction_log_ui_test.js` (updated) | **32 passed, 0 failed** |
| `../leave-corrections/tests/corrections_ui_test.js` (updated) | **21 passed, 0 failed** |
| Client build (`vite build`) | OK |
| `node --check` on every server file | OK |
| Core files vs `main` | Byte-identical (see NO-CORE-CHANGES) |

## What the new API test proves

| Finding | Checks |
|---|---|
| Auth | Both check endpoints return 401 without login |
| #3 | PUT without `reason` / `inclusive_dates` → 200, saved as NULL |
| #7 | `2026-02-30` → 400 on save; `2026-13-01` → 400 on check; nothing changed |
| #1 leave | Force Leave approved using all FL: check with the same days → OK (FL is given back by Undo first); one more day → 400 "Not enough credits"; 0 days → 400; **check is read-only**: leave still Approved, balances, ledger, history unchanged. Rejected leave → 400; missing → 404 |
| #1 tardy | The review's scenario: VL 0.5, deduct 2 → only 0.5 taken; VL raised to 5; check with an empty period → 400 and the tardy is still Deducted with 0.5 taken, VL 5, no ledger or history rows |
| Locks | Closed month: leave check and tardy check → 400 Locked |
| #2 | Reverse with month 13, year 1999, or no month → 400; nothing changed; the monetization is not marked Corrected |
| #2 | The history row's period is the month/year sent (NOVEMBER 2026) |
| #5 | not-applied before anything was recorded again → 409; after the **new** values were recorded → 409 and no row; after the **original** was recorded again → 200; a second time → 409 |
| #6 | Summary rows carry `employee_id`; history for the right employee → 1 row; for another employee (reused id) → empty; without the filter → still works |
| #4 | Rollover pending: tardy check → 400 and tardy save → 400 "Rollover Required"; leave check → 400; after the rollover (today) the same save → 200 |

## What the new UI test proves (real screens)

- Successful edits still use the core actions in order, now starting with the check:
  `check → undo → details → approve` and `check → undo → details → redo`; reverse → monetize unchanged.
- **#1 leave**: changing an approved leave to Force Leave 6 days shows "Not enough credits in Force Leave …
  Nothing was changed". The **only** call sent is `POST /leaves/ID/details/check`. The leave stays Approved,
  balances are untouched and no history row is added.
- **#1 tardy**: the month is closed while the edit form is open. Saving shows "… Locked … Nothing was changed".
  Only `POST /tardy/ID/details/check` is sent. The tardy stays Deducted, and VL and the ledger are unchanged.
- **#2**: the follow-up monetize request is dropped (as if the connection was lost). The admin is told it is not
  known whether the new monetization was recorded and to check the Monetizations list. **No** second
  monetize and **no** not-applied call are made, and no extra monetization is recorded.
- **#6**: the History window requests `/corrections/LEAVE/<id>?employee_id=<employee>`.
- Only the two expected refused calls returned 400, there were no browser errors, and every API call went to the test server.

## Running them

```bash
node docs/corrections-review-fixes/tests/review_fixes_api_test.js
node docs/corrections-review-fixes/tests/review_fixes_ui_test.js <scratch folder for screenshots>
```

The UI test needs the app's Vite server on 5173 and Chrome installed. Both need port 5001 free and the
`correction_log` table present (created by the app's migration on start). Screenshots contain employee
data and are kept outside the repository.
