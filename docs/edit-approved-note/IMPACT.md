# Impact: note in Edit for an approved leave (baseline b4b763f)

## Directly changed
- client/src/pages/Leaves.jsx:32-40, `approvedNote` (text only). Used once, at line 369; shown by EncodeLeaveModal.jsx:264-266.
## Indirectly affected
- docs/leave-day-guard/tests/review2_ui_test.js:39,41 check the current wording.
## Core contact: none
- Read only, to confirm the behaviour: server/routes/leaves.js approve (split from the current balance) and undo (gives back with_pay).
- openEdit, onSave, onCancel and utils/corrections.js stay as they are.
## Contracts at risk: none (no API, schema, or stored value)
## Data (read-only count of approved leaves, 2026-12-21)
- 826 approved: 824 all paid, 1 mixed, 1 all unpaid (both Wellness Leave), none with 0 paid / 0 unpaid.
- Finding 1 can happen with today's data; finding 2 cannot, unless such a row is imported or added.
## Baseline: client build OK. The repo has no lint, typecheck or unit test scripts.
