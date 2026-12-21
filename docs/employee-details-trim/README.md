# Shorter Employee Details card

**Date:** 2026-12-21 · **Baseline:** `7d3bd87`

Civil Status, TIN, GSIS Policy, Status, Entrance of Duty and Office were removed from the Employee Details card on the Employees page. They are already on the Leave Card Report.

| [Before](screenshots/before.png) | [After](screenshots/after.png) |
|---|---|
| ![Before](screenshots/before.png) | ![After](screenshots/after.png) |

The pictures use a made-up name and details.

## Still there
- **On the card:** name, ID, position, all buttons and all leave credits
- **Leave Card Report and Edit Profile:** all six items
- **Employee list:** Office and Status

## Core logic was not changed
Of the 112 app files, 111 are identical to the baseline by git hash. Only `client/src/components/employees/EmployeeDetails.jsx` changed: 27 lines removed, none added. No server or database change.

## Tests
- `tests/details_ui_test.js`: 16 of 16 passed. On the old card, the "removed" checks fail, as they should.
- Client build: OK

The test uses the real screens and database. Everything was undone, and every table was the same afterwards.

## Run again
Needs the Vite dev server on port 5173 and port 5001 free.

    node docs/employee-details-trim/tests/details_ui_test.js <scratch folder>
