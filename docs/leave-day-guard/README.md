# Leave day guard: holidays and duplicate leaves

**Branch:** `feature/leave-day-guard` · **Baseline:** `ui/toast-card` at `a47ad51` ·
[Test report](TEST-REPORT.md) · [Proof that the core is unchanged](NO-CORE-CHANGES.md)

| Step | What | Status |
|---|---|---|
| 1 | Holiday list: automatic detection and Settings > Holidays | Done |
| 2 | Server refuses duplicate leaves and leaves holidays out, for Encode and Edit | Done |
| 3 | The form shows holidays left out, the corrected days and any conflict | Not started |
| 4 | Final documentation and core proof | Not started |

Until step 3, the form still suggests a number of days that includes holidays. The server then refuses to save
and gives the right number, but the form cannot change it. **Steps 2 and 3 should be released together.**

## Rules when a leave is filed or edited

| Case | Result |
|---|---|
| The employee already has a pending or approved leave on one of the days, of any type | Refused, naming that leave |
| The other leave was rejected, or belongs to another employee | Allowed |
| A holiday is counted as a leave day | Refused, with the right number of days |
| Every day is a holiday | Refused: no leave is needed |
| Maternity Leave over a holiday | Allowed, calendar days |
| Dates without a month, such as `14-16`, and no Date From / Date To | Refused |
| Edit that keeps the same days, such as a new reason | Not compared with other leaves again; holidays are still checked |
| Edit of an approved leave | Checked before the approval is undone, so a refusal changes nothing |

- The day count is never changed silently, and the Inclusive Dates text stays as typed.
- Two leaves that share only a holiday or a Sunday are not duplicates, because neither uses a leave day there.
- A leave whose own dates cannot be read cannot be compared. One is stored today: #584 (`14-16`).
- Closed month, pending rollover and invalid values still give the original messages.
- If re-approving an edited leave fails, the app puts the original back. That always works, also for an old
  leave that breaks these rules.
- Sundays inside typed dates are still counted as typed, as before, unless the leave also contains a holiday.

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
| `server/routes/leaveGuard.js` | The rules above. Runs before the original handlers and only reads |
| `server/index.js` | Two added lines that connect the new routes |
| `client/src/components/settings/Holidays.jsx`, `holidays.css` | The screen |
| `client/src/pages/Settings.jsx` | The new tab |

| API (login required) | Purpose |
|---|---|
| `GET /api/holidays?year=` | Holidays of a year |
| `POST /api/holidays` | Add one: `{ date, name }` |
| `PUT /api/holidays/automatic` | Turn an automatic one off or on: `{ date, active }` |
| `DELETE /api/holidays/:id` | Remove an added one |
| `GET /api/holidays/affected?date=` | Leaves to check, read-only |
| `POST /api/leaves/day-check` | What the server would say about some dates, for the form; read-only |

**Database:** one new table, `holidays`, created automatically the first time it is needed. It keeps only added
holidays and turned-off automatic ones. No existing table or column changes. The database backup includes it.

**Rollback:** remove the two route lines in `server/index.js` and the tab in `Settings.jsx`. The table can stay.
