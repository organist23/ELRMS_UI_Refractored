# Code-review fixes: leave corrections and correction history

**Branch:** `fix/corrections-review` (from `ui/leave-card-tardy-monetize`)
**Related:** [../leave-corrections/README.md](../leave-corrections/README.md) · [../correction-log/README.md](../correction-log/README.md)
**Proof:** [TEST-REPORT.md](TEST-REPORT.md) · [NO-CORE-CHANGES.md](NO-CORE-CHANGES.md)

A code review of the Edit / History feature found 8 problems. Seven are fixed here. All fixes are in
the corrections code, **not in the core**: approve, undo, tardy deduct/undo/redo, monetize, the
closed-month lock, the rollover lock, the ledger and the leave card are byte-identical to `main`.

## What was wrong and what changed

| # | Problem (before) | Fix (now) |
|---|---|---|
| 1 | **Refused edit still changed the pay split.** To edit an approved leave or a deducted tardy, the app runs Undo, saves the details, then Approve / Redo. If the new values were refused, the app approved / redid the **original** again, but Approve and Redo work out the pay split again from the **current** balance. Example: VL 0.5, tardy of 2 days → 0.5 taken from VL. VL later rises to 5. An edit with an empty period is refused, Redo runs, and now 2 days are taken, while the message said "Nothing was changed". | New **read-only check** endpoints run the same checks as the save, **before** Undo. Refused values stop there: nothing is undone and nothing changes. For an approved leave the check uses the balances the employee will have **after** Undo (so Force Leave 5 → 5 is allowed). If a later step still fails (for example the connection drops), the message no longer claims "Nothing was changed"; it says the original was applied again and the pay split was worked out again from the current balance. |
| 2 | **Monetization could get stuck as "Corrected".** The reverse step checked the days but not the month/year, so a reversal could be saved and the follow-up monetize then refused. And if the follow-up monetize was sent but the answer was lost, the app recorded the original again, so the days could be monetized twice. | Reverse now checks **everything** core monetize checks (days rounded to 3 decimals, month 1–12, year 2000–2100, balances) **before** saving. The history row's period is always built from the month/year that were checked. The app only records the original again when the server **answered with a refusal**. When there is no answer, it does nothing more and tells the admin to check the Monetizations list. |
| 3 | **Server error on a missing reason.** Saving leave details without `reason` or `inclusive_dates` gave a 500 (an `undefined` was sent to MySQL). | Missing values are saved as empty (NULL). |
| 4 | **Tardy edits ignored the rollover lock.** Leave and monetization edits were blocked while the yearly rollover was pending; tardy edits were not. | Tardy details (save and check) are blocked with "Rollover Required" like the others. |
| 5 | **"Not applied" could be added at any time.** `POST /api/corrections/monetization/:id/not-applied` accepted any monetization with a history, even when the new values **had** been recorded, and could be called twice. | It is accepted only right after a reversal, when the only monetization recorded since then is the **original values** recorded again. Otherwise 409. A second call returns 409 ("already recorded"). |
| 6 | **History could show another employee's record.** History is stored by record id. After importing an older backup, ids can be reused by a different employee's record, which would then show a History link that is not its own. | The summary now includes `employee_id`, and the app matches History links by type + id + employee. The History window asks only for that employee's rows (`?employee_id=`). |
| 7 | **Impossible dates were accepted.** `2026-02-30` passed the format check. | Dates must be real calendar days (checked by round-tripping the date). |
| 8 | Monetization list does a `LIKE` subquery per row (slow with many monetizations). | **Not changed** (deferred). It is a speed concern only; results are correct. |

## How an edit runs now

```
Pending leave  : PUT /leaves/:id/details                         (checks, then saves)
Approved leave : POST /leaves/:id/details/check -> POST /leaves/undo -> PUT /leaves/:id/details -> POST /leaves/approve
Tardy          : POST /tardy/:id/details/check  -> POST /tardy/undo  -> PUT /tardy/:id/details  -> POST /tardy/redo
Monetization   : POST /monetization/:id/reverse (checks everything first) -> POST /monetization
```

If the check refuses, the admin sees the reason and "Nothing was changed", and **no other call is
made**. The save (PUT) runs the same checks again, so a value cannot get through by skipping the check.

### Messages the admin can see

| Situation | Message ends with |
|---|---|
| New values refused (by the check) | "… Nothing was changed." |
| Leave: refused after Undo, original approved again | "… The original leave was approved again (its pay split is worked out again from the current balance)." |
| Tardy: refused after Undo, original applied again | "… The original deduction was applied again (the VL taken is worked out again from the current VL balance)." |
| Monetization: server refused the new values, original recorded again | (as before) the reason; a "Not applied" row is added to the History |
| Monetization: **no answer** from the server | "… it is not known whether the new monetization was recorded. Check the Monetizations list before doing anything else; if it is not there, record it with Monetize VL / SL." |

## New and changed endpoints (all need login)

| Endpoint | Change |
|---|---|
| `POST /api/leaves/:id/details/check` | **New**, read-only. Pending or Approved leave only. Month lock, rollover lock, same checks as the save. Returns `{ ok: true }` or 400 with the reason. |
| `POST /api/tardy/:id/details/check` | **New**, read-only. Deducted or Undone tardy. Month lock, rollover lock, days > 0, period required. |
| `PUT /api/leaves/:id/details` | Uses the same shared checks; real calendar days; missing reason / inclusive dates saved as NULL. |
| `PUT /api/tardy/:id/details` | Now also blocked while the rollover is pending. |
| `POST /api/monetization/:id/reverse` | Checks month (1–12) and year (2000–2100) and rounds days like core monetize, before saving. |
| `GET /api/corrections/summary` | Rows now include `employee_id`. |
| `GET /api/corrections/:type/:id` | Optional `?employee_id=` filter. |
| `POST /api/corrections/monetization/:id/not-applied` | 409 unless the original values were just recorded again after the reversal; 409 on a repeat. |

## Changed files

| File | Change |
|---|---|
| `server/routes/corrections.js` | Shared checks (`checkLeaveDetails`, `checkTardyDetails`, `leaveLockError`, `tardyLockError`, `balanceAfterUndo`, `isRealDay`), the two check endpoints, reverse validation, history employee filter, not-applied guard |
| `client/src/utils/corrections.js` | Calls the check before Undo; honest restore messages; monetization restore only on a server refusal; history fetch by employee |
| `client/src/pages/Leaves.jsx` | History counts keyed by type + id + employee |
| `client/src/components/leaves/{PendingTable,HistoryTable,TardyTable,MonetizationTable}.jsx` | Pass the row's `employee_id` when asking for its History count |
| `client/src/components/leaves/CorrectionHistoryModal.jsx` | Asks for the history of that employee's record only |

No database change, no new table or column, no new dependency.

## Earlier tests updated

Three expectations in the earlier test scripts described the old behaviour and were updated (each is marked
"Updated for docs/corrections-review-fixes" in the script):

- `docs/leave-corrections/tests/corrections_api_test.js`: reverse calls now send month and year, as the app always does.
- `docs/correction-log/tests/correction_log_api_test.js`: "not-applied" after the **new** values were recorded is now refused (409).
- Both UI tests: a refused approved-leave edit now sends only the check call (no Undo / Approve), and the successful edits start with the check call.

## Known limits

- The edit is still several requests in a row, not one database transaction. The check removes the
  common failure (refused values). A crash or lost connection between Undo and Approve / Redo can still
  leave an approved leave in Pending Requests or a tardy Undone, as described in the leave-corrections README.
- #8 (monetization list speed) is not changed.
