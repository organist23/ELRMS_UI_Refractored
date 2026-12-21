# Results for every leave type

Written by `tests/leave_types_test.js`. The numbers are what the current system saved. "Before" is the code before the changes of 2026-12-21.

"Credits left" is the balance of the leave type itself. A new or undone leave can still show its earlier paid and unpaid days, because they are replaced only at the next Approve.

## Counting the days

| Leave type | Monday to Sunday | 3 days, one is a holiday | Same as before? |
|---|---|---|---|
| Vacation Leave | 6 | 2 | Yes |
| Sick Leave | 6 | 2 | Yes |
| Force Leave | 6 | 2 | Yes |
| Special Leave | 6 | 2 | Yes |
| Wellness Leave | 6 | 2 | Yes |
| Solo Parent Leave | 6 | 2 | Yes |
| Maternity Leave | 7 | 3 | Yes |
| Paternity Leave | 6 | 2 | Yes |
| Special Benefits for Women | 6 | 2 | Yes |

## Vacation Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 10.625 |  | Yes |
|  | Approve | 1 | 0 | 9.625 |  | Yes |
|  | Undo | 1 | 0 | 10.625 |  | Yes |
|  | Approve | 1 | 0 | 9.625 |  | Yes |
| Half day | File 0.5 | 0 | 0 | 10.625 |  | Yes |
|  | Approve | 0.5 | 0 | 10.125 |  | Yes |
|  | Undo | 0.5 | 0 | 10.625 |  | Yes |
|  | Approve | 0.5 | 0 | 10.125 |  | Yes |
| All credits | File 10 | 0 | 0 | 10 |  | Yes |
|  | Approve | 10 | 0 | 0 |  | Yes |
|  | Undo | 10 | 0 | 10 |  | Yes |
|  | Approve | 10 | 0 | 0 |  | Yes |
| More than the credits | File 11 | 0 | 0 | 10.625 |  | Yes |
|  | Approve | 10.625 | 0.375 | 0 |  | Yes |
|  | Undo | 10.625 | 0.375 | 10.625 |  | Yes |
|  | Approve | 10.625 | 0.375 | 0 |  | Yes |
| Disapproved | File 1 | 0 | 0 | 10.625 |  | Yes |
|  | Disapprove | 0 | 0 | 10.625 |  | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 10.625 |  | Yes |
|  | Approve | 2 | 0 | 8.625 |  | Yes |
|  | Undo | 2 | 0 | 10.625 |  | Yes |
|  | Edit to 1 | 2 | 0 | 10.625 |  | Yes |
|  | Approve | 1 | 0 | 9.625 |  | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 10.625 |  | Yes |
|  | (credits become 1) | 0 | 0 | 1 |  | Yes |
|  | Approve | 1 | 1 | 0 |  | Yes |
| No credits left before approval | File 1 | 0 | 0 | 10.625 |  | Yes |
|  | (credits become 0) | 0 | 0 | 0 |  | Yes |
|  | Approve | 0 | 1 | 0 |  | Yes |

## Sick Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 1 | 0 | 7.375 | 10.625 | Yes |
|  | Undo | 1 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 1 | 0 | 7.375 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 7.875 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 7.875 | 10.625 | Yes |
| All credits | File 8 | 0 | 0 | 8 | 10.625 | Yes |
|  | Approve | 8 | 0 | 0 | 10.625 | Yes |
|  | Undo | 8 | 0 | 8 | 10.625 | Yes |
|  | Approve | 8 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 9 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 8.375 | 0.625 | 0 | 10.625 | Yes |
|  | Undo | 8.375 | 0.625 | 8.375 | 10.625 | Yes |
|  | Approve | 8.375 | 0.625 | 0 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 8.375 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 2 | 0 | 6.375 | 10.625 | Yes |
|  | Undo | 2 | 0 | 8.375 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 8.375 | 10.625 | Yes |
|  | Approve | 1 | 0 | 7.375 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve | 1 | 1 | 0 | 10.625 | Yes |
| No credits left before approval | File 1 | 0 | 0 | 8.375 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve | 0 | 1 | 0 | 10.625 | Yes |

## Force Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 1 | 0 | 4 | 9.625 | Yes |
|  | Undo | 1 | 0 | 5 | 10.625 | Yes |
|  | Approve | 1 | 0 | 4 | 9.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 4.5 | 10.125 | Yes |
|  | Undo | 0.5 | 0 | 5 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 4.5 | 10.125 | Yes |
| All credits | File 5 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 5 | 0 | 0 | 5.625 | Yes |
|  | Undo | 5 | 0 | 5 | 10.625 | Yes |
|  | Approve | 5 | 0 | 0 | 5.625 | Yes |
| More than the credits | File 6 → **refused** | 0 | 0 | 5 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 5 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 4 | 11.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 2 | 0 | 3 | 8.625 | Yes |
|  | Undo | 2 | 0 | 5 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 5 | 10.625 | Yes |
|  | Approve | 1 | 0 | 4 | 9.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 5 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve | 1 | 1 | 0 | 9.625 | Yes |
| No credits left before approval | File 1 | 0 | 0 | 5 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve | 0 | 1 | 0 | 10.625 | Yes |

## Special Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 3 | 10.625 | Yes |
|  | Approve | 1 | 0 | 2 | 10.625 | Yes |
|  | Undo | 1 | 0 | 3 | 10.625 | Yes |
|  | Approve | 1 | 0 | 2 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 3 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 2.5 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 3 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 2.5 | 10.625 | Yes |
| All credits | File 3 | 0 | 0 | 3 | 10.625 | Yes |
|  | Approve | 3 | 0 | 0 | 10.625 | Yes |
|  | Undo | 3 | 0 | 3 | 10.625 | Yes |
|  | Approve | 3 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 4 → **refused** | 0 | 0 | 3 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 3 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 3 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 3 | 10.625 | Yes |
|  | Approve | 2 | 0 | 1 | 10.625 | Yes |
|  | Undo | 2 | 0 | 3 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 3 | 10.625 | Yes |
|  | Approve | 1 | 0 | 2 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 3 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 1 | 10.625 | **No:** was approved, 1 paid and 1 unpaid |
| No credits left before approval | File 1 | 0 | 0 | 3 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 0 | 10.625 | **No:** was approved, 0 paid and 1 unpaid |

## Wellness Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 1 | 0 | 4 | 10.625 | Yes |
|  | Undo | 1 | 0 | 5 | 10.625 | Yes |
|  | Approve | 1 | 0 | 4 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 4.5 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 5 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 4.5 | 10.625 | Yes |
| All credits | File 5 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 5 | 0 | 0 | 10.625 | Yes |
|  | Undo | 5 | 0 | 5 | 10.625 | Yes |
|  | Approve | 5 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 6 → **refused** | 0 | 0 | 5 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 5 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 5 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 5 | 10.625 | Yes |
|  | Approve | 2 | 0 | 3 | 10.625 | Yes |
|  | Undo | 2 | 0 | 5 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 5 | 10.625 | Yes |
|  | Approve | 1 | 0 | 4 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 5 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 1 | 10.625 | **No:** was approved, 1 paid and 1 unpaid |
| No credits left before approval | File 1 | 0 | 0 | 5 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 0 | 10.625 | **No:** was approved, 0 paid and 1 unpaid |

## Solo Parent Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 1 | 0 | 6 | 10.625 | Yes |
|  | Undo | 1 | 0 | 7 | 10.625 | Yes |
|  | Approve | 1 | 0 | 6 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 6.5 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 7 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 6.5 | 10.625 | Yes |
| All credits | File 7 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 7 | 0 | 0 | 10.625 | Yes |
|  | Undo | 7 | 0 | 7 | 10.625 | Yes |
|  | Approve | 7 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 8 → **refused** | 0 | 0 | 7 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 7 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 7 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 2 | 0 | 5 | 10.625 | Yes |
|  | Undo | 2 | 0 | 7 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 7 | 10.625 | Yes |
|  | Approve | 1 | 0 | 6 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 7 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 1 | 10.625 | **No:** was approved, 1 paid and 1 unpaid |
| No credits left before approval | File 1 | 0 | 0 | 7 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 0 | 10.625 | **No:** was approved, 0 paid and 1 unpaid |

## Maternity Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 105 | 10.625 | Yes |
|  | Approve | 1 | 0 | 104 | 10.625 | Yes |
|  | Undo | 1 | 0 | 105 | 10.625 | Yes |
|  | Approve | 1 | 0 | 104 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 105 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 104.5 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 105 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 104.5 | 10.625 | Yes |
| All credits | File 105 | 0 | 0 | 105 | 10.625 | Yes |
|  | Approve | 105 | 0 | 0 | 10.625 | Yes |
|  | Undo | 105 | 0 | 105 | 10.625 | Yes |
|  | Approve | 105 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 106 → **refused** | 0 | 0 | 105 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 105 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 105 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 105 | 10.625 | Yes |
|  | Approve | 2 | 0 | 103 | 10.625 | Yes |
|  | Undo | 2 | 0 | 105 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 105 | 10.625 | Yes |
|  | Approve | 1 | 0 | 104 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 105 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 1 | 10.625 | **No:** was approved, 1 paid and 1 unpaid |
| No credits left before approval | File 1 | 0 | 0 | 105 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 0 | 10.625 | **No:** was approved, 0 paid and 1 unpaid |

## Paternity Leave

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 1 | 0 | 6 | 10.625 | Yes |
|  | Undo | 1 | 0 | 7 | 10.625 | Yes |
|  | Approve | 1 | 0 | 6 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 6.5 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 7 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 6.5 | 10.625 | Yes |
| All credits | File 7 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 7 | 0 | 0 | 10.625 | Yes |
|  | Undo | 7 | 0 | 7 | 10.625 | Yes |
|  | Approve | 7 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 8 → **refused** | 0 | 0 | 7 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 7 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 7 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 7 | 10.625 | Yes |
|  | Approve | 2 | 0 | 5 | 10.625 | Yes |
|  | Undo | 2 | 0 | 7 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 7 | 10.625 | Yes |
|  | Approve | 1 | 0 | 6 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 7 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 1 | 10.625 | **No:** was approved, 1 paid and 1 unpaid |
| No credits left before approval | File 1 | 0 | 0 | 7 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 0 | 10.625 | **No:** was approved, 0 paid and 1 unpaid |

## Special Benefits for Women

| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |
|---|---|---|---|---|---|---|
| 1 day | File 1 | 0 | 0 | 30 | 10.625 | Yes |
|  | Approve | 1 | 0 | 29 | 10.625 | Yes |
|  | Undo | 1 | 0 | 30 | 10.625 | Yes |
|  | Approve | 1 | 0 | 29 | 10.625 | Yes |
| Half day | File 0.5 | 0 | 0 | 30 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 29.5 | 10.625 | Yes |
|  | Undo | 0.5 | 0 | 30 | 10.625 | Yes |
|  | Approve | 0.5 | 0 | 29.5 | 10.625 | Yes |
| All credits | File 30 | 0 | 0 | 30 | 10.625 | Yes |
|  | Approve | 30 | 0 | 0 | 10.625 | Yes |
|  | Undo | 30 | 0 | 30 | 10.625 | Yes |
|  | Approve | 30 | 0 | 0 | 10.625 | Yes |
| More than the credits | File 31 → **refused** | 0 | 0 | 30 | 10.625 | Yes |
| Disapproved | File 1 | 0 | 0 | 30 | 10.625 | Yes |
|  | Disapprove | 0 | 0 | 30 | 10.625 | Yes |
| Edited from 2 days to 1 | File 2 | 0 | 0 | 30 | 10.625 | Yes |
|  | Approve | 2 | 0 | 28 | 10.625 | Yes |
|  | Undo | 2 | 0 | 30 | 10.625 | Yes |
|  | Edit to 1 | 2 | 0 | 30 | 10.625 | Yes |
|  | Approve | 1 | 0 | 29 | 10.625 | Yes |
| Credits used up before approval | File 2 | 0 | 0 | 30 | 10.625 | Yes |
|  | (credits become 1) | 0 | 0 | 1 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 1 | 10.625 | **No:** was approved, 1 paid and 1 unpaid |
| No credits left before approval | File 1 | 0 | 0 | 30 | 10.625 | Yes |
|  | (credits become 0) | 0 | 0 | 0 | 10.625 | Yes |
|  | Approve → **refused** | 0 | 0 | 0 | 10.625 | **No:** was approved, 0 paid and 1 unpaid |
