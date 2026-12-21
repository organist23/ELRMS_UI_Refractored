# Leave day guard: holidays and duplicate leaves

**Branch:** `feature/leave-day-guard` · **Baseline:** `ui/toast-card` at `a47ad51` ·
[Test report](TEST-REPORT.md) · [Proof that the core is unchanged](NO-CORE-CHANGES.md)

| Step | What | Status |
|---|---|---|
| 1 | Holiday list: automatic detection and Settings > Holidays | Done |
| 2 | Server refuses duplicate leaves and leaves holidays out, for Encode and Edit | Not started |
| 3 | The form shows holidays left out, the corrected days and any conflict | Not started |
| 4 | Final documentation and core proof | Not started |

**After step 1 alone, filing and editing a leave work exactly as before.** The list is not yet used when a
leave is saved.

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
| `server/index.js` | One added line that connects the new routes |
| `client/src/components/settings/Holidays.jsx`, `holidays.css` | The screen |
| `client/src/pages/Settings.jsx` | The new tab |

| API (login required) | Purpose |
|---|---|
| `GET /api/holidays?year=` | Holidays of a year |
| `POST /api/holidays` | Add one: `{ date, name }` |
| `PUT /api/holidays/automatic` | Turn an automatic one off or on: `{ date, active }` |
| `DELETE /api/holidays/:id` | Remove an added one |
| `GET /api/holidays/affected?date=` | Leaves to check, read-only |

**Database:** one new table, `holidays`, created automatically the first time it is needed. It keeps only added
holidays and turned-off automatic ones. No existing table or column changes. The database backup includes it.

**Rollback:** remove the route line in `server/index.js` and the tab in `Settings.jsx`. The table can stay.
