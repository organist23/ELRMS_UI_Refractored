# Plan: check the credits when a leave is approved

**Status:** approved 2026-12-21. **Baseline:** `e252b27`

The messages below are the planned ones. They were shortened afterwards, see [README](README.md) and [the note](../edit-approved-note/README.md).

## Goal
1. Refuse to approve a leave when its credits do not cover all the days, as filing and editing already do.
2. Make the note in Edit correct for these leave types.
3. Stop the note test from saving pictures that can show real employees.

## Type: change to existing features
## Core files involved: none
`server/routes/leaves.js` and the other core files are not edited. The check goes in `server/routes/leaveGuard.js`, which already runs before the core Approve and either refuses the request or passes it on unchanged.

## The new rule

| Leave type | Approve when credits do not cover all the days |
|---|---|
| Special, Wellness, Solo Parent, Maternity, Paternity, Special Benefits for Women | **Refused** (today: approved with days without pay) |
| Vacation, Sick | No change: the rest is without pay |
| Force | No change for now, see "Not included" |

Message: "Not enough credits in Wellness Leave. Remaining: 0.000, needed: 3.000. Click Edit to shorten the leave, or Reject it." With 0 credits left, it suggests only Reject.

- Enough credits: Approve works exactly as before.
- A leave that was undone and is approved again **with the Approve button** is checked too. If it had days without pay, it must be shortened or rejected unless the credits now cover it.
- The automatic approval inside Edit and Remove is **not** checked again. Edit has already checked the credits, and the original leave must always be able to go back.
- Existing approved leaves and balances are not changed.

## The note in Edit
For all leave types except Vacation and Sick:

| Recorded days | Note |
|---|---|
| All paid | No change |
| Some without pay | "This leave has 2 days without pay. If it stays Wellness Leave, changes can be saved only when the employee has enough credits for all the days, and all of them are then paid and deducted." |
| 0 paid and 0 unpaid | "This leave has no paid or unpaid days on record, so no days are given back. If it stays Wellness Leave, changes can be saved only when the employee has enough credits for all the days, and they are then deducted." |

Vacation and Sick Leave keep today's text.

## Steps (each is its own commit, after you agree)
1. **Approve check.** `server/routes/leaveGuard.js`, new `docs/approve-credit-check/tests/approve_credit_api_test.js`. Risk: MEDIUM, a new rule for approving.
2. **Note.** `client/src/pages/Leaves.jsx`, only `approvedNote`. `docs/edit-approved-note/tests/note_ui_test.js` gets Wellness Leave cases and pictures of the form only. Risk: LOW.
3. **Documents.** README, TEST-REPORT and NO-CORE-CHANGES in this folder; the re-run steps in `docs/edit-approved-note/TEST-REPORT.md`.

## Tests
- Two 3-day Wellness Leaves with 3 credits: the first is approved, the second is refused, and its status, the balance and the ledger do not change
- The same refusal for each of the six leave types; exactly enough credits is approved
- Vacation, Sick and Force Leave: same results as without the check
- Undo, then Approve by hand: refused when the credits are short. Edit's automatic put-back still works
- Two approvals at the same moment: only one goes through
- Wellness Leave with days without pay: the save is refused with 0 credits and works with enough, as the note says
- Existing tests: `guard_api_test`, `review_api_test`, `review2_api_test`, `review2_ui_test`, `corrections_api_test`, `review_fixes_api_test`; client build
- Every core file compared with the baseline by hash

The tests use the real database in transactions that are rolled back. Table checksums are compared before and after.

## Manual check
Restart the server, then approve a normal leave and open Edit on an approved Wellness Leave.

## Rollback
Revert the commit of the step. There is no schema or data change to undo.

## Not included
**Rejecting a Force Leave without enough credits.** Reject moves all its days to VL, even when Force Leave has none left, so Force Leave can go below 0 and VL gains days. Refusing to approve such a leave would push the admin towards that Reject, so Force Leave stays as it is until both are fixed together in a separate plan.
