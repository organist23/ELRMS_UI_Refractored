# Test report

Run on 2026-12-21, Node 22.19, MySQL 5.7.26. The tests use the real server and the real database inside one
transaction that is always rolled back. The new tests also compare the checksum and row count of every table
before and after.

## Step 1: holiday list

| Test | Result |
|---|---|
| `tests/holidays_api_test.js` (API end to end) | **67 passed, 0 failed** |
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

## Step 3: the form

| Test | Result |
|---|---|
| `tests/form_ui_test.js` (real screens in Chrome) | **28 passed, 0 failed** |
| Client production build | Passed |

- **Encode**, from Employees and from the Leave Card: ordinary dates are unchanged; holidays are left out and
  named; duplicates, holiday-only dates and dates without a month are explained and cannot be submitted.
- **Edit**, pending and approved: the new count is shown before saving. Leave #993 goes from 3 to 2 days, and 1 day
  returns to Force Leave and to VL (rolled back after the test).
- **Quick clicks:** a triple click stores one leave and shows no error. Submitting before the check has answered
  finishes the check first.
- **Check unavailable:** the form still works, and the server still refuses the duplicate.

Two problems were found by the tests and fixed before the commit: a triple click showed an error after a
successful save, and a quick click on Save was ignored while the dates were being checked.

## Step 5: code-review fixes

| Test | Result |
|---|---|
| `tests/review_api_test.js` (API end to end) | **52 passed, 0 failed** |
| `tests/review_ui_test.js` (real screens in Chrome) | **21 passed, 0 failed** |
| Client production build | Passed |

They cover each of the 11 gaps in [REVIEW-FIXES.md](REVIEW-FIXES.md). The tests of steps 1 to 3 were run again with
the results above. The browser test found one problem, fixed before the commit: a quick Submit forgot the closed-month
confirmation.

## Second code review

| Test | Result |
|---|---|
| `tests/review2_api_test.js` (API end to end) | **26 passed, 0 failed** |
| `tests/review2_ui_test.js` (real screens in Chrome) | **14 passed, 0 failed** |
| Client production build | Passed |
| All 874 stored leaves, read before and after | Same days |

Every test in this report was run again on the final code.

## Simpler messages

The messages, including the green notes in the Edit forms, were reworded and the tests now expect the new text. All tests in this report were run again with the
same results, and the client production build passed. No rule or day count changed.

## Existing tests, run again on the final code

| Test | Result |
|---|---|
| `leave-corrections/tests/corrections_api_test.js` | 54 passed, 0 failed |
| `correction-log/tests/correction_log_api_test.js` | 70 passed, 0 failed |
| `corrections-review-fixes/tests/review_fixes_api_test.js` | 45 passed, 0 failed |
| `rollover-reminder-guards/tests/rollover_api_test.js` | 42 passed, 0 failed |
| `leave-corrections/tests/corrections_ui_test.js` | 21 passed, 0 failed |
| `correction-log/tests/correction_log_ui_test.js` | 32 passed, 0 failed |
| `corrections-review-fixes/tests/review_fixes_ui_test.js` | 39 passed, 0 failed |
| `settings-review-fixes/tests/settings_ui_test.js` | 21 passed, 0 failed |

The settings browser test failed one check in one run during step 5 (20 passed, 1 failed: the message after a
failed backup save) and passed fully in two reruns. That run was much slower. The check counts messages on screen,
so a message that expired meanwhile is the likely cause. The backup code was not changed.

The older browser tests use fixed waiting times. `review_fixes_ui_test.js`, `corrections_ui_test.js` and
`correction_log_ui_test.js` each failed once because a page or window was still loading. All passed fully when run again.

**Changes to the older tests**

- The settings test now expects the Holidays tab.
- Six leave tests picked an employee who already had a leave on the test dates, so the guard refused their sample
  leaves. They now pick an employee with no leave in December.
- Four sample dates typed as `x` or `n` are now real dates.
- The three leave browser tests ignore the form's new read-only check when they compare the list of requests.
  Their sample of 6 days is now `DEC 1-7`, because Dec 6, 2026 is a Sunday and an edit is counted again.

**Not covered**

- `rollover-reminder-guards/tests/rollover_ui_test.js` fails (3 passed, 6 failed). It has no login step, and it
  uses the live app on port 5000, which was not running this code. It needs a login step.
- `api-security/tests/security_e2e.js` was not run, because it needs port 5000, which the running app uses. It
  files a sample leave with the text `SECURITY TEST` as dates, which is now refused, so it needs a real date.
- The desktop window test was not run. Nothing it covers was changed.

## How to run

Port 5001 must be free. The browser tests also need the client dev server on port 5173.

```
node docs/leave-day-guard/tests/holidays_api_test.js
node docs/leave-day-guard/tests/guard_api_test.js
node docs/leave-day-guard/tests/review_api_test.js
node docs/leave-day-guard/tests/review2_api_test.js
node docs/leave-day-guard/tests/holidays_ui_test.js <folder for temporary files>
node docs/leave-day-guard/tests/form_ui_test.js <folder for temporary files>
node docs/leave-day-guard/tests/review_ui_test.js <folder for temporary files>
node docs/leave-day-guard/tests/review2_ui_test.js <folder for temporary files>
```

Some checks use leave #993 (`DEC 23-25`, 3 days). They need updating once that leave is corrected.
