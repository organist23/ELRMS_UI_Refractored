# Proof: core logic was not changed

**Baseline:** `e252b27` · **Compared with:** the branch `feature/approve-credit-check`

- Of the 112 app files (everything outside `docs/`), **110 are identical** by git hash. None was added or removed.
- **Core files:** none changed. `server/routes/leaves.js` (file, approve, undo, reject), the accrual, tardy, monetization, employee and leave card code, the ledger and the database schema are identical.

| Changed file | What changed |
|---|---|
| `server/routes/leaveGuard.js` | 24 lines added, 2 comment lines replaced. No existing code line was removed |
| `client/src/pages/Leaves.jsx` | Only `approvedNote` and its comment, which return text |

## Why the core still decides
- `leaveGuard.js` runs before the core Approve. It refuses the request, or passes it on unchanged.
- The new function `creditsShort` only reads the balance. It writes nothing.
- When the credits are enough, the core code does all the calculating and deducting, as before.
- Outside `approvedNote`, the old and new `Leaves.jsx` have the same SHA-256 (line endings ignored):
  `b21a28184e8e62b0d404221dfe070d6ed9797ed8a17ff57ec023e2c0478bd56c`

## Check it yourself

    git diff --stat e252b27 feature/approve-credit-check -- . ":!docs"

Expected: only the two files above.
