# Test report

Run on 2026-12-21, Node 22.19, MySQL 5.7.26. The tests use the real server and the real database inside one
transaction that is always rolled back. The new tests also compare the checksum and row count of every table
before and after.

## Step 1: holiday list

| Test | Result |
|---|---|
| `tests/holidays_api_test.js` (API end to end) | **52 passed, 0 failed** |
| `tests/holidays_ui_test.js` (real screens in Chrome) | **15 passed, 0 failed** |
| Client production build | Passed |
| Database backup | Contains the `holidays` table |

What they cover:

- **Date reader:** 17 text forms. On all 811 stored leaves that are not rejected it gives the same days as the
  dashboard, and the same count as the stored number of days wherever the dates can be read.
- **Detection:** Holy Week and National Heroes Day for 2024 to 2027; weekdays and count for 2000 to 2100.
- **Counting:** a holiday is left out, a holiday on a Sunday is only a Sunday, Maternity Leave counts all days.
- **API:** login required; add, remove, turn off, turn on; wrong, repeated and missing values are refused.
- **Screen:** list, add, error with typed values kept, turn off and on, change year, confirm before removing,
  leaves to check.
- **Core:** balances, leaves and ledger are identical after every holiday action.

## Existing tests, run again

| Test | Result |
|---|---|
| `leave-corrections/tests/corrections_api_test.js` | 54 passed, 0 failed |
| `correction-log/tests/correction_log_api_test.js` | 70 passed, 0 failed |
| `corrections-review-fixes/tests/review_fixes_api_test.js` | 45 passed, 0 failed |
| `rollover-reminder-guards/tests/rollover_api_test.js` | 42 passed, 0 failed |
| `settings-review-fixes/tests/settings_ui_test.js` | 21 passed, 0 failed |

One expected value was updated in the settings test: the list of tabs now includes Holidays.

**Not run again:** the browser tests of the leave, correction log, review-fix and rollover screens, the security
tests and the desktop window test. Step 1 does not change those screens.

## How to run

Port 5001 must be free. The browser test also needs the client dev server on port 5173.

```
node docs/leave-day-guard/tests/holidays_api_test.js
node docs/leave-day-guard/tests/holidays_ui_test.js <folder for temporary files>
```

Some checks use leave #993 (`DEC 23-25`, 3 days). They need updating once that leave is corrected.
