// Read-only: GET every read endpoint and save the answers, to compare before/after the security change.
// usage: node get_snapshot.js <base url e.g. http://127.0.0.1:5000/api> <out.json> [token]
const fs = require('fs');
const [base, outFile, token] = process.argv.slice(2);
const URLS = [
  '/ping', '/stats', '/system/audit', '/leaves/filing-status', '/leaves/pending',
  '/leaves/history', '/leaves/history?page=2', '/leaves/history?limit=100000',
  '/employees', '/employees?limit=100000&include_inactive=true', '/employees?search=EMP&page=2',
  '/employees/062/leave-card/2026', '/employees/062/yearly-history', '/employees/56780/leave-card/2026',
  '/ledger/history?limit=10', '/ledger/history?page=3', '/tardy', '/accrual/precheck?month=12&year=2026',
  '/system/backup',
];
(async () => {
  const out = {};
  for (const u of URLS) {
    const r = await fetch(base + u, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    let body = await r.text();
    // the backup carries its creation time in a header comment: drop that one line before comparing
    if (u === '/system/backup') body = body.replace(/^-- Created: .*$/m, '-- Created: <time>');
    // the ping answer may carry a timestamp
    out[u] = { status: r.status, body };
  }
  fs.writeFileSync(outFile, JSON.stringify(out));
  console.log(Object.entries(out).map(([u, v]) => `${v.status} ${u} (${v.body.length} bytes)`).join('\n'));
})();
