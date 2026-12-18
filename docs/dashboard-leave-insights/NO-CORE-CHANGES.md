# Proof: no core logic changes

**Feature:** Dashboard "Who's on leave" ([README.md](README.md))
**Branch:** `feature/dashboard-leave-insights`
**Baseline:** `main` at commit `bc1ad04`, before any change was made.

## Summary

| Check | Result |
|---|---|
| Existing files changed | **1 of 76**: `client/src/pages/Dashboard.jsx`, with **3 lines added and 0 removed** |
| Server code (`server/**`) | Unchanged, byte-identical |
| Database schema and migrations | Unchanged, and no new queries |
| API endpoints | None added or changed. The feature only **reads** through two existing `GET` endpoints |
| Routing, auth, context, utils (`App.jsx`, `context/**`, `utils/**`) | Unchanged, byte-identical |
| Leave, credit, ledger and leave card rules | Unchanged, byte-identical |
| `package.json` (root and client) | Unchanged. No new dependency |
| Network requests made by the Dashboard during testing | `GET` only. No `POST`, `PUT` or `DELETE` |

## 1. Every existing file was checksummed before and after

A SHA-256 checksum of **every tracked file** (76 files) was recorded at `bc1ad04` before any code was written, and checked again after the build:

```
75 of 76 files: identical
client/src/pages/Dashboard.jsx: changed (the approved 3-line insertion below)
```

Key core files, first 12 characters of their SHA-256, before and after:

| File | Before | After |
|---|---|---|
| `server/index.js` | `616522c472a6` | `616522c472a6` |
| `server/routes/leaves.js` | `e0dfec154528` | `e0dfec154528` |
| `server/routes/accrual.js` | `17b38db69423` | `17b38db69423` |
| `server/routes/employees.js` | `0c8993077dca` | `0c8993077dca` |
| `server/routes/stats.js` | `de4ab2d81e45` | `de4ab2d81e45` |
| `server/helpers/leaveCard.js` | `c841b0c34c79` | `c841b0c34c79` |
| `server/helpers/ledger.js` | `269bb23df3cf` | `269bb23df3cf` |
| `server/schema.sql` | `5a8927a1eaa5` | `5a8927a1eaa5` |
| `client/src/App.jsx` | `aaa0a5203c50` | `aaa0a5203c50` |
| `client/src/utils/api.js` | `203030c54720` | `203030c54720` |
| `client/src/utils/leaveDays.js` | `1c8179882f5a` | `1c8179882f5a` |
| `client/src/pages/Employees.jsx` | `11ab89566369` | `11ab89566369` |
| `client/src/components/Pagination.jsx` | `16ece1354247` | `16ece1354247` |
| `client/package.json` | `2608470e8da9` | `2608470e8da9` |
| `package.json` | `5d46208ac0e0` | `5d46208ac0e0` |

## 2. The only edit to an existing file

`client/src/pages/Dashboard.jsx`. It only places the new section; the stats, audit and ledger code of the Dashboard is untouched.

```diff
 import { Users, FileClock, AlertCircle, RefreshCw, FileText } from 'lucide-react';
+import LeaveInsights from '../components/dashboard/LeaveInsights';
 ...
       </div>

+      <LeaveInsights />
+
       <div className="premium-card">
         <div className="flex-between mb-24 gap-20">
           <h3 className="font-bold" style={{ fontSize: '1.25rem' }}>Recent Ledger Activity</h3>
```

## 3. New files only add display code

| New file | What it can do |
|---|---|
| `components/dashboard/leaveCalendar.js` | Pure functions over data it is given. No network, storage or database access. It **imports** `CALENDAR_DAY_LEAVES` from `utils/leaveDays.js` read-only, so it follows the same Sunday rule. |
| `components/dashboard/LeaveInsights.jsx` | Calls `api.get('/leaves/history')` and `api.get('/employees')`, both existing read-only endpoints, and keeps the result in browser memory for 5 minutes. Uses the existing `components/Pagination.jsx` as-is (unchanged, checksum identical). Navigates to `/employees` with a selection hint. It never calls `post`, `put` or `delete`. |
| `components/dashboard/leaveInsights.css` | Styles. Every class starts with `li-`, so nothing existing is restyled. |

## 4. Read-only, proven in the running app

During the end-to-end test (see [BUILD-REPORT.md](BUILD-REPORT.md)), every API request from the browser was recorded:

```
18 requests, methods used: GET
/api/system/audit, /api/stats, /api/ledger/history   (existing Dashboard requests)
/api/leaves/history, /api/employees                  (new section)
/api/employees/:id/yearly-history, /api/accrual/precheck  (Employees page, after clicking a name)
```

## How to check it yourself

From the repository root, after the branch is merged or checked out:

```bash
# Only Dashboard.jsx changes outside the new folders, with 3 additions and 0 deletions
git diff --stat bc1ad04 -- . ':!client/src/components/dashboard' ':!docs'

# No server, database, routing, utils or package changes at all (prints nothing)
git diff bc1ad04 -- server client/src/App.jsx client/src/utils client/src/context package.json client/package.json

# The new code never writes through the API (prints nothing)
grep -nE "api\.(post|put|patch|delete)" client/src/components/dashboard/*
```
