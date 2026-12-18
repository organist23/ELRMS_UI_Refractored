# Dashboard: "Who's on leave"

A read-only section on the Dashboard that shows who is on approved leave on a chosen day, week or month, which offices they belong to, and when each person is expected back at work.

- [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) proves that no core logic was changed.
- [BUILD-REPORT.md](BUILD-REPORT.md) is the report from the build and test runs.

## What the admin sees

| Part | What it does |
|---|---|
| **Day / Week / Month** switch | Chooses the period. Week means Monday to Sunday and is shown as Mon–Sat. |
| **◀ ▶** and **Today** | Move to the previous or next day, week or month, or jump back to the current one. |
| **People on leave** (number) | How many different employees have at least one approved leave day in the period. Click it to open or close the list. |
| **By office** (bar chart) | People on leave per office, for the same period. Click a bar to show only that office in the list, and click it again (or the chip) to clear the filter. |
| **List** | Each person's name, EID, office, leave types, leave days in the period (for example `Dec 17–18, 21–23`) and **expected back** date (for example `Wed, Dec 30 · in 12 days`). It is sorted by return date and shows **10 people per page** with the app's standard pager ("Showing 1–10 of 62"). Changing the period or the office filter goes back to page 1. |
| **Refresh** | Reloads the leave data now. The time of the last load is shown next to it. |
| **Name** (click) | Opens the Employees page with that person selected and highlighted. It uses the same hand-off as the leave card's "Back to Employees". |

Only **approved** leave applications are counted. The existing **Pending Approval** tile and the Approval Queue are unchanged.

## How it works

### Data: two existing read-only endpoints

| Request | Used for |
|---|---|
| `GET /api/leaves/history` | All non-pending leave applications. Only rows with `status = 'Approved'` are used. |
| `GET /api/employees?include_inactive=true` | Each employee's office, position and status, for the list and the office chart. |

No endpoint, query, table or column was added or changed. Everything is worked out in the browser.

### Speed: pagination and caching

- **List pagination:** 10 people per page, using the existing shared `components/Pagination.jsx` without changing it. The number and the office chart still count everyone in the period.
- **5-minute in-memory cache:** the data is downloaded once and reused for 5 minutes, so going back to the Dashboard opens instantly with no new request. After 5 minutes, or when **Refresh** is clicked, it is downloaded again, so new approvals appear. The cache lives only in browser memory: nothing is stored on disk or on the server.
- **One request at a time:** if the section asks for data while a download is already running, it waits for that download instead of starting a second one.
- **Why the server isn't paginating:** the server cannot filter leaves by date, because most records only have text dates, which are read in the browser. Server-side paging would need a new endpoint, which means editing the protected `server/index.js`. Measured today, the full load is about 270 KB and takes about 0.05 s.

### Working out the leave days

Most leave records have no `date_from`/`date_to` (459 of 463). They only have the free-text **inclusive dates**, written without a year, for example `DECEMBER 18, 28-29`, `MAY 22,25,26-27` or `AUG 3-4, SEPTEMBER 1`. The new helper `leaveCalendar.js` reads this text as follows:

1. **Months:** a month name sets the month. Only the first three letters are used, so typos like `SEPETEMBER` and `OCTTOBER` still work.
2. **Days:** single days (`18`), ranges (`28-29`) and lists (`22,25`) are all read.
3. **Year:** taken from the date the leave was filed (`applied_at`). If the leave month is 6 or more months away from the filing month, the year wraps. For example, a January leave filed in December belongs to the next year. In the current data every leave falls within one month of its filing date.
4. **Sundays:** not counted as leave days, except for Maternity Leave. This is the same rule as the app's existing day count in `utils/leaveDays.js`.
5. **Fallback:** if the text can't be read, `date_from`/`date_to` are used. Records that can be read neither way are left out, and the note under the section says how many.

### Expected return date

This is the first **Mon–Sat working day** after the person's leave ends. If the leave continues past the end of the chosen period, or picks up again right after a Sunday, the return date is taken after the whole continuous leave.

The system has no holiday calendar, so a return date can fall on a holiday. The section says so in its note.

## Files

| File | Status | Purpose |
|---|---|---|
| `client/src/components/dashboard/leaveCalendar.js` | new | Reads the leave days, works out periods, return dates and office counts. Pure functions with no network or storage access. |
| `client/src/components/dashboard/LeaveInsights.jsx` | new | The dashboard section: controls, number, office chart, paginated list, cache and Refresh. |
| `client/src/components/dashboard/leaveInsights.css` | new | Its styles. Respects reduced-motion settings. |
| `client/src/pages/Dashboard.jsx` | **+3 lines** | One `import` and one `<LeaveInsights />` placed below the stat tiles. |
| `docs/dashboard-leave-insights/*.md` | new | This documentation. |

No new package was added. The charts are plain HTML and CSS.
