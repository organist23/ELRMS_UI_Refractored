# Test report

**Date:** 2026-12-21 · **Baseline:** `e252b27` · **Tested code:** the final version, with the shorter messages · **Result:** all passed

| Test | Result |
|---|---|
| `tests/approve_credit_api_test.js` (new) | 34 passed |
| `../edit-approved-note/tests/note_ui_test.js` (Wellness and Force Leave cases added) | 22 passed |
| `../leave-day-guard/tests/guard_api_test.js` | 53 passed |
| `../leave-day-guard/tests/review_api_test.js` | 52 passed |
| `../leave-day-guard/tests/review2_api_test.js` | 26 passed |
| `../leave-day-guard/tests/review2_ui_test.js` (two checks updated to the new wording) | 14 passed |
| `../leave-corrections/tests/corrections_api_test.js` | 54 passed |
| `../corrections-review-fixes/tests/review_fixes_api_test.js` | 45 passed |
| Client build | OK |

The tests use the real server and the real database in a transaction that is rolled back, and each one confirmed that the database was the same afterwards.

## What the new test covers

| Case | Result |
|---|---|
| Two 3-day Wellness Leaves with 3 credits | First approved, second refused; it can still be rejected |
| Each of the six types, 1.5 credits for 2 days | Refused; leave, balances and ledger unchanged |
| Each of the six types, 2 credits for 2 days | Approved with pay |
| Vacation, Sick, Force Leave, 1 credit for 3 days | Approved as 1 paid, 2 without pay, as before |
| Leave with days without pay, undone, then Approve | Refused; works after shortening it with Edit |
| The same leave put back automatically | Approved again with its original split |
| Two approvals at the same moment | One approved, one refused |

The note test also saves a 3-day Wellness Leave with 1 paid and 2 unpaid days: refused with 0 credits, saved with enough, as the note says.

## Not run
The other UI tests, and the tests for the correction log, holidays, rollover and API security. The Approve button's red message was not tested in the browser: the API test checks the server's answer, and the button's existing code, which was not changed, shows it. The repo has no lint, typecheck or unit test scripts.

## Run again
Port 5001 must be free. Run one test at a time, and do not save anything in ELRMS meanwhile.

    node docs/approve-credit-check/tests/approve_credit_api_test.js
