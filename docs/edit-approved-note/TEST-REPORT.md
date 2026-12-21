# Test report

**Date:** 2026-12-21 · **Baseline:** `b4b763f` · **Result:** all passed

This is the report for the first version of the note. The test now also covers Wellness and Force Leave and the shorter texts (22 checks), see [the later report](../approve-credit-check/TEST-REPORT.md).

| Check | Result |
|---|---|
| `tests/note_ui_test.js` (new) | 13 passed, 0 failed |
| `../leave-day-guard/tests/review2_ui_test.js` (existing, not modified) | 14 passed, 0 failed |
| Client build | OK before and after |

Both tests use the real screens and server with the real database, inside one transaction that is rolled back. Every table had the same checksum and row count before and after.

## Note compared with the actual balance

| Case | Edit | VL before | VL after | Note |
|---|---|---|---|---|
| 3 paid | 3 days to 2 days | 5 | 6 | 1 day goes back |
| 1 paid, 2 without pay | Reason only | 5 | 3 | Days without pay may become paid and be deducted |
| 0 paid, 0 without pay | 3 days to 2 days | 5 | 3 | No days given back; its days may be deducted |

A leave with 1 day without pay and no paid days was also opened to check its text. It was not saved.

## Not run
The other test suites in `docs/` were not run again. The three that were changed together with the previous version of this note do not check its text. The repo has no lint, typecheck or unit test scripts.

## Run again
Needs the Vite dev server on port 5173 and port 5001 free. Run one test at a time, and do not save anything in ELRMS meanwhile.

    node docs/edit-approved-note/tests/note_ui_test.js <scratch folder>

The run replaces the pictures in `screenshots/`. They show only the form, with a made-up employee.
