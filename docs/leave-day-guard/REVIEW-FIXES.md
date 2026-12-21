# Code-review fixes

A code review of this feature found 11 gaps, and a [second review](#second-review) found 8 more. All are fixed. The core logic was not edited: see
[NO-CORE-CHANGES.md](NO-CORE-CHANGES.md).

| # | Gap | Now |
|---|---|---|
| 1 | A pending leave could be approved although it counted a holiday or duplicated another leave | Approve checks both first and explains what to do. The original Approve then runs unchanged |
| 2 | A saved leave made only of holidays could not be corrected; rejecting a Force Leave would move its days to VL | Edit offers **Remove This Leave (holiday only)**. Undo Approval gives the days back, then only the status changes to Rejected |
| 3 | Editing a half-day leave changed it to a full day | 0.5 stays 0.5 while the dates are the same |
| 4 | The same typed Sunday could be filed twice | Sundays are compared when the saved leave counted them |
| 5 | Dates typed without a year, months ahead, could be read as last year | When the month is 4 to 8 months from the filing month, the form asks for the year or for Date From and Date To |
| 6 | Check leaves gave an all-clear although some leaves could not be read | Those leaves are listed separately. The form also names a leave it could not compare |
| 7 | Check leaves listed leaves that had nothing to do with the holiday (half days, typed Sundays) | Only leaves with too many days for a holiday, or a missing whole day after a holiday was removed |
| 8 | The dashboard still showed people on leave on a holiday, and returning on one | "Who's on leave" uses the same holiday list. Maternity Leave still counts holidays |
| 9 | A leave from a closed month blocked its dates for good | The admin can confirm that its days were already given back. The confirmation, with the name of the admin, is kept in that leave's correction history |
| 10 | If the day check failed once, the form could stay on a wrong number | Submit asks again, and the form checks again after a refused save |
| 11 | "(3 DAYS)" in the dates was read as the 3rd of the month | Such notes are skipped. Any other word or number that is not understood is refused, never guessed |

| Remove a leave made only of holidays | Leave from a closed month |
|---|---|
| ![Remove This Leave](screenshots/edit-cancel.png) | ![Confirm over a closed-month leave](screenshots/encode-closed-month.png) |

## Second review

A second review of the fixed code found 8 more gaps. All are fixed, again without editing the core.

| # | Gap | Now |
|---|---|---|
| 1 | Changing only the leave type turned a half day into a full day | 0.5 stays while the dates are the same |
| 2 | Typing `DEC 14-20` and then picking the same range charged the Sunday | A picked range never counts Sundays |
| 3 | Editing only the reason removed typed Sundays from the count; a Sunday-only leave could not be edited | Typed Sundays stay while the dates are the same, unless the dates include a holiday |
| 4 | Two half days on one date were refused as a duplicate | Allowed. More than one whole day in total is refused |
| 5 | A backwards range such as `JUNE 16-14` was read as 29 days | Refused. `JAN 30-2` still means Jan 30 to Feb 2 |
| 6 | Approved leaves with extra words could disappear from the dashboard | The dashboard skips such words. `AM`, `PM` and typos such as `JULLY` are now understood everywhere |
| 7 | `DEC 24-31, 1-2` was read as Dec 1-2 | Refused: the second month must be typed |
| 8 | An unclear year was noticed only in the first month | Every month is checked |

All 874 stored leaves are read as the same days before and after these changes. Tests:
`tests/review2_api_test.js` and `tests/review2_ui_test.js`.

## Changed decisions

Two earlier decisions changed because of the review:

- **No override for duplicates** now has one exception: a leave from a closed month (9), because it can no longer
  be edited. An open leave can never be confirmed away.
- **The dashboard was left alone** at first. It now follows the holiday list (8). It only displays data.

## Details

- **Approve, for a leave that was approved before and then undone.** Clicking Approve checks holidays, but an old
  duplicate may be approved again. The automatic steps of Edit (Undo, save, Approve) are always allowed to approve
  again, so a leave can never be stranded in Pending Requests.
- **Dates.** The server and the dashboard now read dates the same way, including a typed year and small typos in
  the month. The code exists twice, in `server/helpers/leaveDates.js` and `client/src/utils/leaveDateText.js`. A test
  checks that both give the same days.
- **Dashboard cache.** The section keeps its data for 5 minutes. After changing a holiday, click Refresh to see it
  at once.

## Files

| File | Change |
|---|---|
| `server/helpers/leaveDayRules.js` | New: the shared rules, moved out of the guard |
| `server/routes/leaveCancel.js` | New: cancel a leave without leave days |
| `server/routes/leaveGuard.js` | Also runs before Approve; closed-month confirmation |
| `server/helpers/leaveDates.js`, `server/routes/holidays.js` | Stricter date reading; Check leaves |
| `server/index.js` | One more added line, for the cancel route |
| `client/src/utils/cancelLeave.js`, `leaveDateText.js` | New |
| `EncodeLeaveModal.jsx`, `Leaves.jsx`, `Holidays.jsx`, `CorrectionHistoryModal.jsx` | The new messages and buttons |
| `LeaveInsights.jsx`, `leaveCalendar.js` | Dashboard uses the holiday list |

New API, login required: `POST /api/leaves/:id/cancel/check` (read-only) and `POST /api/leaves/:id/cancel`. There is
no database change.
