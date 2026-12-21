# Plan: remove repeated information from Employee Details

**Status:** approved and done, 2026-12-21. **Baseline:** `7d3bd87`

## Goal
Remove Civil Status, TIN, GSIS Policy, Status, Entrance of Duty and Office, with their values, from the Employee Details card on the Employees page. They are already on the Leave Card Report.

## Type: change to an existing screen (display only)
## Core files involved: none

## Impact
- **Changed:** `client/src/components/employees/EmployeeDetails.jsx`, lines 81 to 106 (the block with the six items).
- **Not changed:** the name, ID, position, buttons and leave credits on the same card; the Leave Card Report; the Edit and Register forms; the employee list, which still shows Office and Status; the server and the database.
- **Still where to see them:** all six on the Leave Card Report and in Edit Profile.

## Step (one commit)
1. Remove the block. Risk: LOW.

## Tests
- On the real screen: the six items are gone; the name, ID, position, four actions and all leave credits are the same as before
- The Leave Card Report and Edit Profile still show all six with the same values
- Client build; every other app file identical by hash

## Rollback: revert the commit
