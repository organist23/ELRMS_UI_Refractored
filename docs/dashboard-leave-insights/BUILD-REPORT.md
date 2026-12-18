# Build report: Dashboard "Who's on leave"

**Date:** 2026-12-18
**Branch:** `feature/dashboard-leave-insights`, from `main` at `bc1ad04`
**Scope:** new read-only Dashboard section. See [README.md](README.md) for how it works and [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md) for the proof.

## Results at a glance

| Check | Result |
|---|---|
| Client production build (Vite) | Passed |
| Leave-day reading on real data | **463 of 463** approved leaves read. For every one, the number of days found equals the record's own `num_days` |
| End-to-end run in the real app (headless Chrome) | All scenarios passed (table below) |
| API methods used by the Dashboard | `GET` only |
| Existing files changed | 1, `Dashboard.jsx`, with 3 lines added |
| Checksums of the other 75 tracked files | Identical to the baseline |

## 1. Build

`vite build` passed with no errors or warnings.

## 2. Leave-day reading, checked against every approved leave

The helper was run on all 463 approved leave applications in the database (read-only queries):

```
approved: 463, read: 463, unreadable: 0
day count matches num_days: 463/463
```

The inclusive-dates text came in 22 different shapes, for example `MONTH 9`, `MONTH 9-9`, `MONTH 9,9,9`, `MONTH 9-9, 9-9` and two months in one entry. Typos such as `SEPETEMBER`, `OCTTOBER` and `AUG` were also handled.

## 3. End-to-end test in the running app

The real app was run in headless Chrome against the real database, using read-only actions only.

| Scenario | Result |
|---|---|
| Dashboard opens on **Day**, today (Fri, Dec 18, 2026) | 6 people on leave. Offices: MHO 3, MUNICIPAL HEALTH OFFICE 2, MACCO-MEO 1 |
| Click the number | The list opens with 6 rows |
| **Week** (Dec 14 – 19) | 6 people |
| **Month** (December 2026) | 8 people |
| ◀ to November, then October | 22 people, then 62 people |
| Click the top office bar (October) | The list filters to "10 people from MO" |
| **Today** | Back to the current period |
| Click a name (ARSENIO, KEVIN O.) | The Employees page opens with that employee selected and highlighted |
| Network log | 18 API requests, **all GET** |

Sample rows (December 2026):

| Employee | Leave | Leave days | Expected back |
|---|---|---|---|
| NAVARRETE, MICHELLE D. | WL, VL | Dec 16–18, 21–23, 28 (7 days) | Tue, Dec 29 |
| ALCANTARA, WINSTON ESMEDIA | VL | Dec 21–23, 28–29 (5 days) | Wed, Dec 30 |
| ARSENIO, KEVIN O. | SPL, VL, WL | Dec 7–9, 14–18, 21–23, 28–29 (13 days) | Wed, Dec 30 |

## 3b. Pagination and caching test

The same headless Chrome setup, with a log of every API request:

| Scenario | Result |
|---|---|
| Day view, 6 people | All 6 shown, no pager (10 or fewer) |
| October, 62 people, page 1 | 10 rows, "Showing 1–10 of 62" |
| Next page, then page 7 | "Showing 11–20 of 62", then the last page with 2 rows ("Showing 61–62 of 62") |
| Click an office bar while on page 7 | Back to page 1, filtered |
| Move to the next month | Back to page 1 ("Showing 1–10 of 22") |
| Go to Employees, then back to Dashboard | **No new** `/api/leaves/history` request (served from the 5-minute cache) |
| Click Refresh | Exactly 1 new request. "Updated" time changes |
| First load | Exactly 1 `/api/leaves/history` request, even in React's development mode, which mounts components twice |
| Methods used | `GET` only |

## 4. Accessibility and UX checks

- Every control is a real button, with `aria-pressed` on the Day/Week/Month switch and the office bars, and `aria-expanded` on the number.
- The period label is announced to screen readers when it changes (`aria-live`).
- Keyboard focus rings are visible. Hover, active and disabled states are styled. "Today" is disabled while already on the current period.
- Loading shows a placeholder, a failed load shows an error message, and empty periods show "No one is on approved leave in this day/week/month."
- Animations switch off when reduced motion is set in the system.
- On narrow screens the number and chart stack. The list shows 10 people per page with the app's standard pager, and scrolls sideways if the screen is too narrow.

## 5. Known limitations

| Limitation | Effect | Possible follow-up |
|---|---|---|
| No holiday calendar in the system | A return date can fall on a holiday. The section says so in its note | Add a holiday list, which would be a new feature |
| Office names are typed inconsistently in employee records (for example `MHO` and `MUNICIPAL HEALTH OFFICE`) | They show as separate bars | Clean up the office values in the employee records, a data task |
| The year of a leave is inferred from its filing date | Correct for all current data, where every leave is within one month of filing. A leave filed 6 or more months ahead would be placed in the wrong year | Fill `date_from`/`date_to` when encoding leaves |
| The section downloads all leave records once (cached for 5 minutes) | About 270 KB and 0.05 s today. It grows by roughly 850 records a year | If it ever gets slow, add a read-only date-range endpoint. That would be a server change and needs approval |
