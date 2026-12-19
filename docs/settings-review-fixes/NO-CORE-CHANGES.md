# Proof: core logic was not changed

**Fixes:** [README.md](README.md) · **Branch:** `fix/settings-review` · **Compared with:** `main` at `e34bc3b`

## Summary

| Check | Result |
|---|---|
| Server files (`server/`, all 25 tracked) | **All byte-identical** to `main` |
| Leave, tardy, monetization, accrual, rollover, corrections, ledger, leave card, auth logic | **All byte-identical** (table below) |
| Database schema and migrations (`schema.sql`, `helpers/migrations.js`) | Byte-identical; no table, column or row changed |
| API endpoints | None added, changed or removed (backup endpoint `GET /api/system/backup` unchanged) |
| Shared client code (`utils/api.js`, `utils/corrections.js`, `context/NotificationContext.jsx`) | Byte-identical |
| Files changed | 7, all in the Settings page, the About profile or the desktop shell (list below) |
| New dependencies | None |

## Protected files, compared with `main`

Git object ids (first 10 characters) of the working files; "same" means identical to `main`:

```
7c5c35ec02  same  server/routes/leaves.js
fe07527270  same  server/routes/tardy.js
ea7b030d74  same  server/routes/monetization.js
bae683b1c3  same  server/routes/accrual.js
019d26d627  same  server/routes/employees.js
07fbe45594  same  server/routes/leaveCard.js
8f8ec5db55  same  server/routes/ledger.js
763bb42422  same  server/routes/system.js        (backup endpoint)
54241c1b6a  same  server/routes/auth.js
a7d0a0a442  same  server/routes/stats.js
b43ddcc1d2  same  server/routes/corrections.js
a46010c920  same  server/helpers/leaveCard.js
c947bd7c5d  same  server/helpers/ledger.js
584aa118cc  same  server/helpers/closedMonth.js
0df619c9fa  same  server/helpers/rolloverGuard.js
a5f1ba25d9  same  server/helpers/leaveTypes.js
cbd14b0406  same  server/helpers/auth.js
71a8f3c3e2  same  server/helpers/migrations.js
82add05d8a  same  server/constants.js
1d799a1be2  same  server/db.js
7cb77eb4b0  same  server/schema.sql
9db092fc73  same  server/index.js
05796f5497  same  client/src/utils/corrections.js
03d46287cc  same  client/src/utils/api.js
0fd765c409  same  client/src/context/NotificationContext.jsx
```

Reproduce:

```bash
for f in server/routes/leaves.js server/routes/system.js server/schema.sql; do
  [ "$(git rev-parse main:$f)" = "$(git hash-object $f)" ] && echo "same  $f" || echo "CHANGED  $f"
done
```

## Changed files (`git diff --numstat main`, outside `docs/`)

```
34  2  main.js
 8  1  preload.js
19  2  client/src/pages/Settings.jsx
10  3  client/src/components/settings/DeveloperProfile.jsx
 2  1  client/src/components/settings/developerProfile.css
 1  1  client/src/developer/README.md
 0  1  client/src/developer/profile.json
```

## Why these changes cannot affect leave records

- **`Settings.jsx`**: only what happens **after** the backup file is received changed (which message is
  shown, and when the temporary address is released). The request to the server, the handlers of the
  Yearly Rollover button and the General / Database / About tabs are unchanged.
- **`main.js` / `preload.js`**: only how links, new windows and downloads are handled by the desktop window.
  The backend start-up, the PDF export (`export-pdf`) and the menu are unchanged. Nothing here talks to
  the database.
- **About profile files**: display only (no API calls).
- The UI test ran against the real server and real database inside one transaction that was rolled back,
  and the database fingerprint (row counts, balance sums, max ids, record hashes) was identical before and
  after; it also confirmed the page made **no write calls** (only read-only `GET`s).
