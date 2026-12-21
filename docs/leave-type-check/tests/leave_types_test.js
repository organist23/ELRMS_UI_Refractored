// Every leave type: are the days computed as expected, and exactly as before the changes of 2026-12-21?
// usage: node leave_types_test.js      (writes ../RESULTS.md)
// "Before" is the server code of commit b4b763f, taken from git into a temporary folder. "Now" is the real server.
// Both get the same steps, on the real database, in a transaction that is rolled back (leave-day-guard harness).
// The leave card sorts by time only, so rows saved in the same second can swap places (see README.md). Here every
// ledger row gets its own second before the card is read, so that the card's numbers can be compared.
// The expected values are worked out here, in whole thousandths, without using the server's code.
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { run, check, root, serverDir } = require('../../leave-day-guard/tests/harness');
const BEFORE = 'b4b763f';

const TYPES = [ // name, column, credits, may be without pay
  ['Vacation Leave', 'vacation_leave', 10.625, true], ['Sick Leave', 'sick_leave', 8.375, true], ['Force Leave', 'force_leave', 5, true],
  ['Special Leave', 'special_leave', 3, false], ['Wellness Leave', 'wellness_leave', 5, false], ['Solo Parent Leave', 'solo_parent_leave', 7, false],
  ['Maternity Leave', 'maternity_leave', 105, false], ['Paternity Leave', 'paternity_leave', 7, false], ['Special Benefits for Women', 'special_benefits_for_women', 30, false],
];
const COLS = [...TYPES.map(t => t[1]), 'leave_w_o_pay'];
const k = (n) => Math.round(Number(n || 0) * 1000);
const show = (n) => String(n / 1000);

run(async ({ call, q }) => {
  // ---------- the leaves already on record (only counted) ----------
  const real = await q(`SELECT leave_type, COUNT(*) n, SUM(ABS(IFNULL(with_pay,0) + IFNULL(without_pay,0) - num_days) > 0.0005) wrong FROM leave_applications WHERE status = 'Approved' GROUP BY leave_type ORDER BY leave_type`);
  check('approved leaves on record: paid + unpaid = number of days, for all of them', real.length > 0 && real.every(r => Number(r.wrong) === 0), real);

  // ---------- the old server code ----------
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'elrms-before-'));
  process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 1e8 });
  for (const f of git('ls-tree', '-r', '--name-only', BEFORE, 'server').toString().trim().split('\n').filter(x => x.endsWith('.js'))) {
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.writeFileSync(path.join(tmp, f), git('show', `${BEFORE}:${f}`));
  }
  process.env.NODE_PATH = path.join(serverDir, 'node_modules'); Module._initPaths();
  const db = require(path.join(serverDir, 'db')); // already bound to the test transaction
  const oldDb = require(path.join(tmp, 'server/db'));
  Object.assign(oldDb, { execute: db.execute, query: db.query, getConnection: db.getConnection });
  const express = require('express');
  const app = express(); app.use(express.json());
  for (const r of ['leaveGuard', 'leaves', 'leaveCard', 'corrections']) app.use(require(path.join(tmp, 'server/routes', r)));
  await new Promise((r, no) => app.listen(5002, '127.0.0.1', (e) => (e ? no(e) : r())));
  const callOld = async (m, u, b) => { const r = await fetch('http://127.0.0.1:5002/api' + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, data: await r.json() }; };
  check('the old code really is the old code', !fs.readFileSync(path.join(tmp, 'server/routes/leaveGuard.js'), 'utf8').includes('creditsShort') && fs.readFileSync(path.join(serverDir, 'routes/leaveGuard.js'), 'utf8').includes('creditsShort'));

  await q('DELETE FROM holidays');
  const [{ id: E }] = await q('SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id WHERE e.is_active = 1 ORDER BY e.id LIMIT 1');
  await q('DELETE FROM leave_applications WHERE employee_id = ?', [E]);

  // dates that give exactly n leave days from Monday, March 1, 2027
  const { splitLeaveDays } = require(path.join(serverDir, 'helpers/leaveDates'));
  const { holidayMap } = require(path.join(serverDir, 'helpers/holidays'));
  const dates = async (type, n) => {
    const days = [];
    for (let d = Date.UTC(2027, 2, 1); ; d += 864e5) {
      days.push(new Date(d).toISOString().slice(0, 10));
      if (days.length >= n && splitLeaveDays(days, type, await holidayMap(days)).charged.length >= Math.ceil(n)) break;
    }
    const text = (d) => `${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL'][Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
    return { date_from: days[0], date_to: days.at(-1), inclusive_dates: days.length === 1 ? text(days[0]) : `${text(days[0])} - ${text(days.at(-1))}` };
  };

  // ---------- expected values ----------
  const expect = (type, col, mayBeUnpaid, checksCredits) => {
    const privilege = !['Vacation Leave', 'Sick Leave'].includes(type); const force = type === 'Force Leave';
    return {
      file: (s, n) => { if (privilege && (n > s.b[col] || (force && n > s.b.vacation_leave))) return false; Object.assign(s, { status: 'Pending Approval', n, paid: 0, unpaid: 0 }); return true; },
      approve: (s) => {
        if (checksCredits && !mayBeUnpaid && s.n > s.b[col]) return false;
        const paid = Math.min(s.n, s.b[col]);
        if (force && paid > s.b.vacation_leave) return false;
        Object.assign(s, { status: 'Approved', paid, unpaid: s.n - paid });
        s.b[col] -= paid; s.b.leave_w_o_pay += s.unpaid; if (force) s.b.vacation_leave -= paid; return true;
      },
      undo: (s) => { s.b[col] += s.paid; s.b.leave_w_o_pay -= s.unpaid; if (force) s.b.vacation_leave += s.paid; s.status = 'Pending Approval'; return true; },
      disapprove: (s) => { if (force) { s.b[col] -= s.n; s.b.vacation_leave += s.n; } s.status = 'Rejected'; return true; },
      edit: (s, n) => { s.n = n; return true; },
      credits: (s, n) => { s.b[col] = n; return true; },
    };
  };

  const SCENARIOS = (c) => [
    ['1 day', c, [['file', 1], ['approve'], ['undo'], ['approve']]],
    ['Half day', c, [['file', 0.5], ['approve'], ['undo'], ['approve']]],
    ['All credits', Math.floor(c), [['file', Math.floor(c)], ['approve'], ['undo'], ['approve']]],
    ['More than the credits', c, [['file', Math.floor(c) + 1], ['approve'], ['undo'], ['approve']]],
    ['Disapproved', c, [['file', 1], ['disapprove']]],
    ['Edited from 2 days to 1', c, [['file', 2], ['approve'], ['undo'], ['edit', 1], ['approve']]],
    ['Credits used up before approval', c, [['file', 2], ['credits', 1], ['approve']]],
    ['No credits left before approval', c, [['file', 1], ['credits', 0], ['approve']]],
  ];

  const play = async (send, [type, col, , mayBeUnpaid], start, steps, checksCredits) => {
    await q('SAVEPOINT scenario');
    const b = Object.fromEntries(TYPES.map(t => [t[1], k(t[2])])); b.leave_w_o_pay = 0; b[col] = k(start);
    if (type === 'Force Leave') b.vacation_leave = k(10.625);
    const s = { b, status: null, n: 0, paid: 0, unpaid: 0 };
    await q('UPDATE leave_balances SET ? WHERE employee_id = ?', [Object.fromEntries(COLS.map(c => [c, b[c] / 1000])), E]);
    // a clean leave card that starts with these balances
    const book = { vacation_leave: 'vl_bal', sick_leave: 'sl_bal', special_leave: 'sp_bal', force_leave: 'fl_bal', wellness_leave: 'wl_bal', solo_parent_leave: 'spl_bal', maternity_leave: 'mat_bal', paternity_leave: 'pat_bal', special_benefits_for_women: 'sbw_bal' };
    await q('DELETE FROM ledger WHERE employee_id = ?', [E]); await q('DELETE FROM yearly_credits_archive WHERE employee_id = ?', [E]);
    const year = new Date().getFullYear();
    const max = (await q('INSERT INTO ledger SET ?', [{ employee_id: E, transaction_desc: 'Start', transaction_type: 'REGISTRATION', action_date: `${year}-12-01 08:00:00`, ...Object.fromEntries(Object.entries(book).map(([c, l]) => [l, b[c] / 1000])) }])).insertId;
    const model = expect(type, col, mayBeUnpaid, checksCredits);
    const seen = []; const wrong = []; let id = null;
    for (const [what, n] of steps) {
      let r = { status: 200, data: {} };
      const details = n && what !== 'credits' ? { leave_type: type, num_days: n, reason: 'check', ...(await dates(type, n)) } : null;
      if (what === 'file') { r = await send('POST', '/leaves/apply', { employee_id: E, ...details }); id = (await q('SELECT MAX(id) m FROM leave_applications WHERE employee_id = ?', [E]))[0].m; }
      if (what === 'approve') r = await send('POST', '/leaves/approve', { application_id: id, manual: true });
      if (what === 'undo') r = await send('POST', '/leaves/undo', { application_id: id });
      if (what === 'disapprove') r = await send('POST', '/leaves/reject', { application_id: id });
      if (what === 'edit') r = await send('PUT', `/leaves/${id}/details`, { ...details, edit_context: 'Approved' });
      if (what === 'credits') await q(`UPDATE leave_balances SET ${col} = ? WHERE employee_id = ?`, [n, E]);
      const ok = model[what](s, k(n));
      const [row] = await q('SELECT * FROM leave_balances WHERE employee_id = ?', [E]);
      const [leave] = id ? await q('SELECT * FROM leave_applications WHERE id = ?', [id]) : [];
      const got = { ok: r.status === 200, b: Object.fromEntries(COLS.map(c => [c, k(row[c])])), status: leave?.status ?? null, n: k(leave?.num_days), paid: k(leave?.with_pay), unpaid: k(leave?.without_pay) };
      const want = { ok, b: { ...s.b }, status: s.status, n: s.n, paid: s.paid, unpaid: s.unpaid };
      if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push({ what, got, want, answer: r.data });
      seen.push({ what: n === undefined ? what : `${what} ${n}`, ...got, error: r.data?.error || null });
      if (!ok) break; // refused: nothing more to do with this leave
    }
    const ledger = await q('SELECT * FROM ledger WHERE id > ? ORDER BY id', [max]);
    for (const [i, l] of ledger.entries()) await q('UPDATE ledger SET action_date = ? WHERE id = ?', [`${year}-12-01 09:00:${String(i).padStart(2, '0')}`, l.id]);
    ledger.forEach(l => { delete l.id; delete l.action_date; });
    const last = ledger.at(-1);
    const creditsSet = steps.some(x => x[0] === 'credits') && !seen.at(-1).ok;
    if (last && !creditsSet && Object.entries(book).some(([c, l]) => k(last[l]) !== s.b[c])) wrong.push({ what: 'ledger balance', last, want: s.b });
    const card = (await send('GET', `/employees/${E}/leave-card/${year}`)).data;
    if (!Array.isArray(card.rows) || !Array.isArray(card.privilegeRows)) wrong.push({ what: 'leave card', card });
    else if (!steps.some(x => x[0] === 'credits')) { // credits set by hand are not in the ledger
      const end = card.rows.at(-1);
      if (k(end.vl.balance) !== s.b.vacation_leave || k(end.sl.balance) !== s.b.sick_leave) wrong.push({ what: 'leave card balance', end, want: s.b });
      const isVlSl = ['Vacation Leave', 'Sick Leave'].includes(type); const side = type === 'Sick Leave' ? 'sl' : 'vl';
      if (s.status === 'Approved') {
        const shown = isVlSl ? [end[side].deduct_w_pay, end[side].deduct_wo_pay] : [card.privilegeRows.at(-1)?.absence_w_pay, 0];
        if (k(shown[0]) !== s.paid || k(shown[1]) !== s.unpaid) wrong.push({ what: 'leave card days', shown, want: s });
        if (type === 'Force Leave' && k(end.vl.deduct_w_pay) !== s.paid) wrong.push({ what: 'leave card, VL side of Force Leave', end, want: s });
      }
    }
    const cardText = JSON.stringify([card.rows, card.privilegeRows, card.closingPrivileges, card.startingBalance]).replace(/"(id|action_date|last_updated)":("[^"]*"|\d+|null),?/g, '');
    await q('ROLLBACK TO SAVEPOINT scenario');
    return { seen, wrong, ledger, card: cardText };
  };

  // ---------- run ----------
  const lines = []; let same = 0; let changed = 0; let steps = 0;
  for (const t of TYPES) {
    lines.push('', `## ${t[0]}`, '', '| Case | Step | Paid | Unpaid | Credits left | VL left | Same as before? |', '|---|---|---|---|---|---|---|');
    for (const [name, start, list] of SCENARIOS(t[2])) {
      const before = await play(callOld, t, start, list, false);
      const now = await play(call, t, start, list, true);
      const intended = !t[3] && /before approval/.test(name); // the approval check added on 2026-12-21
      check(`${t[0]}, ${name}: now as expected`, now.wrong.length === 0, now.wrong);
      check(`${t[0]}, ${name}: before as expected`, before.wrong.length === 0, before.wrong);
      const equal = JSON.stringify([now.seen, now.ledger, now.card]) === JSON.stringify([before.seen, before.ledger, before.card]);
      if (intended) {
        const [o, c] = [before.seen.at(-1), now.seen.at(-1)];
        check(`${t[0]}, ${name}: only Approve differs: it was partly or fully unpaid, now it is refused and nothing moves`,
          !equal && o.ok && o.unpaid > 0 && !c.ok && /^Not enough .* credits/.test(c.error) && now.ledger.length === 0 && JSON.stringify(before.seen.slice(0, -1)) === JSON.stringify(now.seen.slice(0, -1)), [o, c]);
        changed++;
      } else { check(`${t[0]}, ${name}: balances, days, messages, ledger and leave card are exactly as before`, equal, ['seen', 'ledger', 'card'].filter(p => JSON.stringify(now[p]) !== JSON.stringify(before[p])).map(p => { const [x, y] = [before[p], now[p]].map(v => (typeof v === 'string' ? v : JSON.stringify(v))); let i = 0; while (x[i] === y[i]) i++; return { part: p, before: x.slice(Math.max(0, i - 150), i + 60), now: y.slice(Math.max(0, i - 150), i + 60) }; })); same++; }
      now.seen.forEach((x, i) => {
        steps++;
        const o = before.seen[i]; const eq = JSON.stringify(o) === JSON.stringify(x);
        const label = x.what.replace(/^credits (.*)/, '(credits become $1)').replace(/^file (.*)/, 'File $1').replace(/^edit (.*)/, 'Edit to $1').replace(/^(approve|undo|disapprove)$/, m => m[0].toUpperCase() + m.slice(1));
        lines.push(`| ${i ? '' : name} | ${label}${x.ok ? '' : ' → **refused**'} | ${show(x.paid)} | ${show(x.unpaid)} | ${show(x.b[t[1]])} | ${t[0] === 'Vacation Leave' ? '' : show(x.b.vacation_leave)} | ${eq ? 'Yes' : `**No:** was approved, ${show(o.paid)} paid and ${show(o.unpaid)} unpaid`} |`);
      });
    }
  }

  // ---------- counting the days ----------
  const { countLeaveDays } = await import(pathToFileURL(path.join(root, 'client/src/utils/leaveDays.js')).href);
  const count = [];
  for (const [type] of TYPES) {
    const m = type === 'Maternity Leave';
    const ask = async (send, date_from, date_to, inclusive_dates) => (await send('POST', '/leaves/day-check', { employee_id: E, leave_type: type, date_from, date_to, inclusive_dates })).data;
    const week = ['2027-03-01', '2027-03-07', 'MAR 1-7']; const hol = ['2027-11-29', '2027-12-01', 'NOV 29 - DEC 1'];
    const r = [await ask(call, ...week), await ask(callOld, ...week), await ask(call, ...hol), await ask(callOld, ...hol)];
    const got = [r[0].correct_days, r[2].correct_days, countLeaveDays(week[0], week[1], type)];
    check(`${type}: Monday to Sunday is ${m ? 7 : 6} days, 3 days with a holiday are ${m ? 3 : 2}, same as before`, JSON.stringify(got) === JSON.stringify(m ? [7, 3, 7] : [6, 2, 6]) && JSON.stringify([r[0], r[2]]) === JSON.stringify([r[1], r[3]]), [got, r]);
    count.push(`| ${type} | ${got[0]} | ${got[1]} | Yes |`);
  }

  fs.writeFileSync(path.join(__dirname, '../RESULTS.md'), [
    '# Results for every leave type', '',
    'Written by `tests/leave_types_test.js`. The numbers are what the current system saved. "Before" is the code before the changes of 2026-12-21.', '',
    '"Credits left" is the balance of the leave type itself. A new or undone leave can still show its earlier paid and unpaid days, because they are replaced only at the next Approve.', '',
    '## Counting the days', '', '| Leave type | Monday to Sunday | 3 days, one is a holiday | Same as before? |', '|---|---|---|---|', ...count, ...lines, '',
  ].join('\n'));
  console.log(`SUMMARY types ${TYPES.length}, cases ${same + changed} (${same} exactly as before, ${changed} changed on purpose), steps ${steps}, leaves on record ${real.reduce((a, r) => a + Number(r.n), 0)}`);
  console.log(real.map(r => `${r.leave_type} ${r.n}`).join(', '));
});
