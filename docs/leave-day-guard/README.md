# Leave day guard: holidays and duplicate leaves

**Branch:** `feature/leave-day-guard` · **Baseline:** `ui/toast-card` at `a47ad51` ·
[Test report](TEST-REPORT.md) · [Code-review fixes](REVIEW-FIXES.md) · [Proof that the core is unchanged](NO-CORE-CHANGES.md)

| Step | What | Status |
|---|---|---|
| 1 | Holiday list: automatic detection and Settings > Holidays | Done |
| 2 | Server refuses duplicate leaves and leaves holidays out, for Encode and Edit | Done |
| 3 | The form shows holidays left out, the corrected days and any conflict | Done |
| 4 | Final documentation and core proof | Done |
| 5 | [Code-review fixes](REVIEW-FIXES.md) | Done |

## The form

The same form is used for Encode (Employees and Leave Card) and for Edit (Approval Queue).

| Holiday left out | Duplicate refused |
|---|---|
| ![Encode with a holiday](screenshots/encode-holiday.png) | ![Encode with a duplicate](screenshots/encode-duplicate.png) |

- The form checks the dates shortly after they are entered. Number of Days shows the count without holidays, with
  the holidays named below it.
- Submit is off when there is a duplicate, only holidays, or dates without a month. If it is clicked before the
  check has answered, the form finishes the check first, then saves or shows the problem.
- Edit counts the days again when it opens. If the count differs from the saved one, it says so before saving:

  ![Edit with a new count](screenshots/edit-recount.png)
- If the check cannot be reached, the form still works. The server checks again on every save.
- A double click sends the leave once.

## First use

1. Restart the app so the server loads the new code. The `holidays` table is created automatically.
2. In Settings > Holidays, add this year's announced and local holidays, and turn off any that were moved.
3. Use Check leaves on each holiday to find leaves to correct.

## Rules when a leave is filed or edited

| Case | Result |
|---|---|
| The employee already has a pending or approved leave on one of the days, of any type | Refused, naming that leave |
| The other leave was rejected, or belongs to another employee | Allowed |
| A holiday is counted as a leave day | Refused, with the right number of days |
| Every day is a holiday | Refused: no leave is needed |
| Maternity Leave over a holiday | Allowed, calendar days |
| Dates without a month, such as `14-16`, and no Date From / Date To | Refused |
| Dates that go backwards, such as `JUNE 16-14` or `DEC 24-31, 1-2` | Refused |
| A pending leave is approved | Same checks as filing |
| The other leave is from a closed month | Allowed after the admin confirms that its days were given back |
| A saved leave made only of holidays | Edit > Remove This Leave |
| Dates without a year, 4 to 8 months from the filing month | Refused until the year is clear |
| Edit that keeps the same days, such as a new reason | Not compared with other leaves again; holidays are still checked |
| Edit of an approved leave | Checked before the approval is undone, so a refusal changes nothing |

- The day count is never changed silently, and the Inclusive Dates text stays as typed.
- Two leaves that share only a holiday or a Sunday are not duplicates, because neither uses a leave day there.
- A leave whose own dates cannot be read cannot be compared. The form and Check leaves name it. One is stored
  today: #584 (`14-16`).
- Messages are written in plain words and say what to do next.
- Closed month, pending rollover and invalid values still give the original messages.
- If re-approving an edited leave fails, the app puts the original back. That always works, also for an old
  leave that breaks these rules.
- Sundays inside typed dates are still counted as typed, as before, unless the leave also contains a holiday. An
  edit keeps them while the dates stay the same; new dates are counted without Sundays.
- Two half days on the same date are not duplicates.

## Existing leaves to review

Nothing was changed in these. They were stored before this feature.

- **Overlapping pairs (leave numbers):** 40 and 142, 109 and 172, 185 and 271, 351 and 478, 610 and 767, 854 and
  958, 907 and 958, 854 and 993.
- **Holidays that were counted:** use Check leaves in Settings > Holidays. For example, #993 (`DEC 23-25`) is
  stored as 3 days and should be 2.

## Settings > Holidays

![Settings, Holidays tab](screenshots/settings-holidays.png)

**Automatic, for any year from 2000 to 2100, without internet**

- Fixed date: New Year's Day, Araw ng Kagitingan, Labor Day, Independence Day, Ninoy Aquino Day, All Saints'
  Day, Bonifacio Day, Immaculate Conception, Christmas Day, Rizal Day, Last Day of the Year.
- By rule: Maundy Thursday and Good Friday (from the date of Easter), National Heroes Day (last Monday of
  August).

**Added by the admin:** Eid'l Fitr, Eid'l Adha, Chinese New Year, Black Saturday, extra or moved days, and local
holidays. These are announced each year, so the system cannot know them. Check the yearly proclamation.

- **Turn off** an automatic holiday that was moved or is not observed. This applies to that year only.
- **Check leaves** lists pending and approved leaves whose saved days do not match the holiday list. The list
  also opens after a change. It never changes a leave or a balance: correct a leave with Edit in the Approval
  Queue. A leave in a closed month needs a Manual Balance Adjustment.
- Holidays are whole days. Maternity Leave runs in calendar days, so it still counts holidays and Sundays.

## How it is built

| File | Purpose |
|---|---|
| `server/helpers/holidays.js` | Automatic holidays; creates the `holidays` table |
| `server/helpers/leaveDates.js` | Reads the days a leave covers from its Inclusive Dates text (read-only) |
| `server/routes/holidays.js` | The API below |
| `server/routes/leaveGuard.js` | The rules above. Runs before the original handlers. Its only write is a history line for a closed-month confirmation |
| `server/helpers/leaveDayRules.js` | The rules, shared by the guard and the cancel route |
| `server/routes/leaveCancel.js` | Cancels a leave that has no leave days |
| `server/index.js` | Three added lines that connect the new routes |
| `client/src/components/settings/Holidays.jsx`, `holidays.css` | The screen |
| `client/src/pages/Settings.jsx` | The new tab |
| `client/src/components/modals/EncodeLeaveModal.jsx` | The messages and the day count without holidays |
| `client/src/pages/Leaves.jsx` | Approve shows the new messages; Edit can cancel a leave |
| `client/src/components/dashboard/` | "Who's on leave" uses the holiday list |

| API (login required) | Purpose |
|---|---|
| `GET /api/holidays?year=` | Holidays of a year |
| `POST /api/holidays` | Add one: `{ date, name }` |
| `PUT /api/holidays/automatic` | Turn an automatic one off or on: `{ date, active }` |
| `DELETE /api/holidays/:id` | Remove an added one |
| `GET /api/holidays/affected?date=` | Leaves to check, read-only |
| `POST /api/leaves/:id/cancel/check`, `POST /api/leaves/:id/cancel` | Check and cancel a leave without leave days |
| `POST /api/leaves/day-check` | What the server would say about some dates, for the form; read-only |

**Database:** one new table, `holidays`, created automatically the first time it is needed. It keeps only added
holidays and turned-off automatic ones. No existing table or column changes. The database backup includes it.

**Rollback:** revert the client files, and remove the three route lines in `server/index.js` and the tab in `Settings.jsx`. The table can stay.
