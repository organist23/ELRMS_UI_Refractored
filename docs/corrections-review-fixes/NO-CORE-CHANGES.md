# Proof: core logic was not changed

**Fixes:** [README.md](README.md) · **Branch:** `fix/corrections-review` · **Base:** `ui/leave-card-tardy-monetize` (`8181fa3`) · **Main:** `a6cdbbf`

## Summary

| Check | Result |
|---|---|
| Tracked files outside `docs/` | 96; **88 byte-identical** to the branch base |
| Files changed | 8: `server/routes/corrections.js` (the corrections feature's own file) and 7 client files of the Edit / History screens |
| Leave, tardy, monetization, accrual, rollover, ledger, leave card, auth logic | **All byte-identical to `main`** (table below) |
| `migrations.js`, `schema.sql`, `index.js` | Byte-identical to the branch base (no new change) |
| Database | No table, column or migration added or changed |
| Existing core endpoints | None changed |
| New dependencies | None |

## Protected core files

Git object ids (first 10 characters) of the working files, compared with `main`:

```
7c5c35ec02  same as main  server/routes/leaves.js
fe07527270  same as main  server/routes/tardy.js
ea7b030d74  same as main  server/routes/monetization.js
bae683b1c3  same as main  server/routes/accrual.js
019d26d627  same as main  server/routes/employees.js
07fbe45594  same as main  server/routes/leaveCard.js
8f8ec5db55  same as main  server/routes/ledger.js
763bb42422  same as main  server/routes/system.js
54241c1b6a  same as main  server/routes/auth.js
a7d0a0a442  same as main  server/routes/stats.js
a46010c920  same as main  server/helpers/leaveCard.js
c947bd7c5d  same as main  server/helpers/ledger.js
584aa118cc  same as main  server/helpers/closedMonth.js
0df619c9fa  same as main  server/helpers/rolloverGuard.js
a5f1ba25d9  same as main  server/helpers/leaveTypes.js
cbd14b0406  same as main  server/helpers/auth.js
82add05d8a  same as main  server/constants.js
1d799a1be2  same as main  server/db.js
71a8f3c3e2  same as branch base  server/helpers/migrations.js   (approved additions from the correction-log branch)
7cb77eb4b0  same as branch base  server/schema.sql               (approved additions from the correction-log branch)
9db092fc73  same as branch base  server/index.js                 (route mount from the leave-corrections branch)
```

Reproduce:

```bash
for f in server/routes/leaves.js server/routes/tardy.js server/routes/monetization.js; do
  [ "$(git rev-parse main:$f)" = "$(git hash-object $f)" ] && echo "same  $f" || echo "CHANGED  $f"
done
```

## Changed files (`git diff --numstat` against the branch base)

```
193  73  server/routes/corrections.js
 24   6  client/src/utils/corrections.js
  3   2  client/src/pages/Leaves.jsx
  2   2  client/src/components/leaves/CorrectionHistoryModal.jsx
  1   1  client/src/components/leaves/HistoryTable.jsx
  1   1  client/src/components/leaves/MonetizationTable.jsx
  1   1  client/src/components/leaves/PendingTable.jsx
  1   1  client/src/components/leaves/TardyTable.jsx
```

## Why the core still decides every balance change

- The new check endpoints only **read** (proved: balances, ledger, leave and tardy rows and history are
  identical before and after each check call; see TEST-REPORT).
- They use the core's own lock helpers unchanged: `assertMonthOpen` (closed month) and
  `getRolloverStatus` / `rolloverRequiredMessage` (rollover).
- Balances still change only through the existing core endpoints (`/leaves/undo`, `/leaves/approve`,
  `/tardy/undo`, `/tardy/redo`, `/monetization`) and the corrections feature's existing reverse step,
  whose give-back amount is unchanged (it now only checks more before saving).
- `balanceAfterUndo` copies the amounts the core Undo gives back (paid days to the leave's balance,
  and to VL too for Force Leave) to check an edit **before** Undo; it never writes.
