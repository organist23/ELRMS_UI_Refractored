# Plan: correct the note for editing an approved leave

## Goal: the note must match what saving does to the balance
## Type: change to existing feature (text only)
## Core files involved: none

| Recorded days | Note |
|---|---|
| All paid | unchanged |
| Some without pay | current sentence, plus: "Saving any change, even only the reason, works out the pay again from the current balance: if the employee has credits now, days without pay may become paid and be deducted." |
| 0 paid and 0 unpaid | "This leave has no paid or unpaid days on record, so no days are given back. Saving any change may deduct its days from the balance." (no example) |

## Steps (one commit)
1. Leaves.jsx: approvedNote only. Risk: LOW.
2. docs/edit-approved-note/ (all documentation for this fix): PLAN, IMPACT, README, TEST-REPORT, NO-CORE-CHANGES, tests/, screenshots/
## Tests
- Three notes on the real screen, and the two balance cases from the review (VL 5 -> 3; 0/0 row drops by 2)
- Existing review2_ui_test.js still passes unmodified; client build
- Hash comparison: every app file except Leaves.jsx identical to b4b763f; Leaves.jsx differs only in approvedNote
- Tests use the real database in one transaction that is rolled back; checksums compared before/after
## Rollback: revert the single commit
