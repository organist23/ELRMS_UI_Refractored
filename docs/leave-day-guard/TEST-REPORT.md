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

## Step 2: duplicates and holidays when saving

| Test | Result |
|---|---|
| `tests/guard_api_test.js` (API end to end) | **53 passed, 0 failed** |

- **Core comparison:** the same 21 apply, approve, undo and reject calls were run on the original handlers alone
  and through the guard. Answers, balances, 15 ledger rows and stored leaves are identical, including split pay
  and Force Leave.
- **Duplicates:** same type, other type, one shared day, a range over two months, pending and approved leaves;
  rejected leaves and other employees do not block.
- **Double click:** of three identical requests sent at once, one is stored. With the queue switched off, this
  check fails as it should.
- **Holidays:** `DEC 23-25` is saved and approved as 2 days with pay and 0 without pay.
- **Edit:** pending and approved leaves, using the app's own edit code. A refusal happens before Undo. When
  Approve fails, the original leave and balance are put back.
- **Order of messages:** closed month, rollover and invalid dates still give the original messages.

## Existing tests, run again after step 2

| Test | Result |
|---|---|
| `leave-corrections/tests/corrections_api_test.js` | 54 passed, 0 failed |
| `correction-log/tests/correction_log_api_test.js` | 70 passed, 0 failed |
| `corrections-review-fixes/tests/review_fixes_api_test.js` | 45 passed, 0 failed |
| `rollover-reminder-guards/tests/rollover_api_test.js` | 42 passed, 0 failed |
| `leave-corrections/tests/corrections_ui_test.js` | 21 passed, 0 failed |
| `correction-log/tests/correction_log_ui_test.js` | 32 passed, 0 failed |
| `corrections-review-fixes/tests/review_fixes_ui_test.js` | 39 passed, 0 failed |
| `settings-review-fixes/tests/settings_ui_test.js` (after step 1) | 21 passed, 0 failed |

**Changes to the older tests**

- The settings test now expects the Holidays tab.
- Six leave tests picked an employee who already had a leave on the test dates, so the guard refused their sample
  leaves. They now pick an employee with no leave in December.
- Four sample dates typed as `x` or `n` are now real dates. No other expected result was changed.

**Not covered**

- `rollover-reminder-guards/tests/rollover_ui_test.js` fails (3 passed, 6 failed). It has no login step, and it
  uses the live app on port 5000, which was not running this code. It needs a login step.
- `api-security/tests/security_e2e.js` was not run, because it needs port 5000, which the running app uses. It
  files a sample leave with the text `SECURITY TEST` as dates, which is now refused, so it needs a real date.
- The desktop window test was not run. Nothing it covers was changed.

## How to run

Port 5001 must be free. The browser test also needs the client dev server on port 5173.

```
node docs/leave-day-guard/tests/holidays_api_test.js
node docs/leave-day-guard/tests/guard_api_test.js
node docs/leave-day-guard/tests/holidays_ui_test.js <folder for temporary files>
```

Some checks use leave #993 (`DEC 23-25`, 3 days). They need updating once that leave is corrected.
