# Leave computation check: all 9 leave types

**Date:** 2026-12-21 · **Result:** 228 of 228 checks passed

## Answer
**Yes, the leave days are computed exactly as before.** Balances, paid and unpaid days, ledger entries and the leave card are the same for every leave type.

There is **one difference, made on purpose**: six leave types can no longer be approved without enough credits. Before, the missing days became days without pay.

## Result for each leave type

| Leave type | Days computed correctly | Same as before | Approved without enough credits |
|---|---|---|---|
| Vacation Leave | Yes | Yes | Extra days are without pay, as before |
| Sick Leave | Yes | Yes | Extra days are without pay, as before |
| Force Leave | Yes, also deducted from VL | Yes | Extra days are without pay, as before |
| Special Leave | Yes | Yes | **Refused (new)** |
| Wellness Leave | Yes | Yes | **Refused (new)** |
| Solo Parent Leave | Yes | Yes | **Refused (new)** |
| Maternity Leave | Yes, Sundays and holidays count | Yes | **Refused (new)** |
| Paternity Leave | Yes | Yes | **Refused (new)** |
| Special Benefits for Women | Yes | Yes | **Refused (new)** |

Every number is in [RESULTS.md](RESULTS.md).

## What was tested
Each leave type went through the same 8 cases, 72 in total:

| Case | What should happen |
|---|---|
| 1 day | Deducted on Approve, returned on Undo |
| Half day | 0.5 is deducted and returned |
| All credits | The balance becomes 0 |
| More than the credits | Vacation and Sick: the extra is without pay. Other types: cannot be filed |
| Disapproved | No change. Force Leave: the days move to VL |
| Edited from 2 days to 1 | Only 1 day stays deducted |
| Some credits used up before approval | See the table above |
| No credits left before approval | See the table above |

- **60 cases** are exactly as before.
- **12 cases** changed on purpose: the last two cases for the six types marked "new".
- **Counting days:** Monday to Sunday is 6 days, and 7 for Maternity Leave. Three days with one holiday are 2 days, and 3 for Maternity Leave.
- **Leaves on record:** for all 826 approved leaves, paid + unpaid days equal the number of days.

## How it was tested
1. The expected numbers were worked out separately, without using the system's code.
2. The same steps were run on the code from before the changes (`b4b763f`) and on the current code.
3. Both were compared with the expected numbers and with each other.

The tests used the real database with sample balances for one employee. Everything was undone, and every table was the same afterwards.

## Limits
- The check runs the server directly. It does not click through the screens, so rules that exist only in the form, such as at most 3 days for the first Wellness Leave, are not part of it.
- The leaves on record were checked for paid + unpaid days only. Their dates were not counted again.
- **Order on the leave card.** The card sorts entries by time only. When a test approved, undid and approved a leave again within one second, the entries sometimes appeared in a different order. This did not happen in 90 normal edits, and no leave card on record has entries from the same second. The old code does the same. The comparison above gives each entry its own time.

## Run again
Port 5001 and 5002 must be free. Do not save anything in ELRMS meanwhile. It takes about 10 seconds.

    node docs/leave-type-check/tests/leave_types_test.js
