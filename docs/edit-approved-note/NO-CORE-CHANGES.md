# Proof: core logic was not changed

**Baseline:** `b4b763f`

- Of the 112 app files (everything outside `docs/`), **111 are identical** to the baseline by git hash. None was added or removed.
- The only changed file is `client/src/pages/Leaves.jsx` (18 lines added, 9 removed).
- In that file, only the `approvedNote` function and its comment changed. With that block left out, the old and new file have the same SHA-256 (line endings ignored):
  `b21a28184e8e62b0d404221dfe070d6ed9797ed8a17ff57ec023e2c0478bd56c`
- `approvedNote` reads two numbers and returns text. It sends no request and changes no value.
- **No server file changed**, so Approve, Undo, the paid/unpaid split, the month lock, the ledger and the database schema are as before.
- The edit steps in `client/src/utils/corrections.js` are identical.

## Check it yourself
Before the commit:

    git diff --stat b4b763f -- . ":!docs"

After the commit:

    git diff --stat b4b763f fix/edit-approved-note -- . ":!docs"

Expected: only `client/src/pages/Leaves.jsx`.
