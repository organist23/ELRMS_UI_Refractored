// API E2E for the code-review fixes of the corrections feature (docs/corrections-review-fixes).
// Real server/index.js on :5001, REAL database inside ONE transaction that is always ROLLED BACK.
const path = require('path');
const net = require('net');
const serverDir = 'C:/Users/Admin/Desktop/ELRMS_UI_Enhanced/ELRMS_refractor/server';
process.chdir(serverDir);

const RealDate = Date; let fakeNow = null;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length === 0 && fakeNow !== null) super(fakeNow); else super(...a); }
  static now() { return fakeNow ?? RealDate.now(); }
}
global.Date = FakeDate;

const db = require(path.join(serverDir, 'db'));
const auth = require(path.join(serverDir, 'helpers/auth'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)}`); if (ok && info !== undefined) console.log('      ', JSON.stringify(info)); };
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

const fingerprint = async (c) => {
  const q = async (sql) => JSON.stringify((await c.query(sql))[0]);
  return JSON.stringify({
    counts: await q('SELECT (SELECT COUNT(*) FROM leave_applications) a, (SELECT COUNT(*) FROM ledger) l, (SELECT COUNT(*) FROM tardy_deductions) t, (SELECT COUNT(*) FROM employees) e, (SELECT COUNT(*) FROM accrual_logs) ac, (SELECT COUNT(*) FROM yearly_action_logs) y'),
    sums: await q('SELECT SUM(vacation_leave) vl, SUM(sick_leave) sl, SUM(leave_w_o_pay) wop, SUM(special_leave+force_leave+wellness_leave+solo_parent_leave) p FROM leave_balances'),
    maxIds: await q('SELECT (SELECT MAX(id) FROM leave_applications) a, (SELECT MAX(id) FROM ledger) l, (SELECT MAX(id) FROM tardy_deductions) t, (SELECT MAX(id) FROM correction_log) c'),
    corrections: await q('SELECT COUNT(*) n FROM correction_log'),
    apps: await q('SELECT MD5(GROUP_CONCAT(CONCAT_WS("|",id,leave_type,num_days,status,date_from,date_to,reason) ORDER BY id)) h FROM leave_applications'),
    tardy: await q('SELECT MD5(GROUP_CONCAT(CONCAT_WS("|",id,equivalent_day,status,period_text,remarks) ORDER BY id)) h FROM tardy_deductions'),
  });
};

(async () => {
  const probe = (host) => new Promise(r => { const so = net.connect({ port: 5001, host }); so.on('connect', () => { so.destroy(); r(true); }); so.on('error', () => r(false)); setTimeout(() => { so.destroy(); r(false); }, 1500); });
  for (const h of ['127.0.0.1', '::1']) if (await probe(h)) { console.log('ABORT: something already listens on ' + h + ':5001'); process.exit(2); }
  process.env.PORT = '5001';
  // CREATE TABLE would commit the test transaction, so the table must already exist (made by the app's migration)
  const [[ct]] = await db.query("SELECT COUNT(*) n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'correction_log'");
  if (!ct.n) { console.log('ABORT: correction_log does not exist yet; start the app once so the migration creates it'); process.exit(2); }

  const before = await fingerprint(db);
  const conn = await db.getConnection();
  await conn.beginTransaction();
  const wrapper = new Proxy(conn, { get(t, p) {
    if (p === 'commit' || p === 'release') return async () => {};
    if (p === 'beginTransaction') return async () => { await t.query('SAVEPOINT sp'); };
    if (p === 'rollback') return async () => { await t.query('ROLLBACK TO SAVEPOINT sp'); };
    const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; } });
  db.execute = (...a) => conn.execute(...a);
  db.query = (...a) => conn.query(...a);
  db.getConnection = async () => wrapper;
  require(path.join(serverDir, 'index.js'));
  await sleep(1500);

  let token = auth.createSession('admin');
  const call = async (method, url, body, tok = token) => {
    const r = await fetch('http://127.0.0.1:5001/api' + url, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body && method !== 'GET' ? JSON.stringify(body) : undefined });
    let data = null; try { data = await r.json(); } catch {}
    return { status: r.status, data };
  };
  const q = (sql, p) => conn.query(sql, p).then(r => r[0]);
  const bal = async (id) => (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [id]))[0];
  const maxLedger = async () => (await q('SELECT MAX(id) m FROM ledger'))[0].m;
  const logs = (type, id) => q('SELECT * FROM correction_log WHERE record_type = ? AND record_id = ? ORDER BY id', [type, id]).then(rows => rows.map(r => ({ ...r, before: JSON.parse(r.before_data), after: JSON.parse(r.after_data) })));
  const logCount = async () => (await q('SELECT COUNT(*) n FROM correction_log'))[0].n;
  const ledgerSince = (id, from) => q('SELECT id, transaction_type, leave_type, transaction_desc, vl_bal, sl_bal FROM ledger WHERE employee_id = ? AND id > ? ORDER BY id', [id, from]);

  try {
    const now = new RealDate();
    const [acc] = await q('SELECT year, month FROM accrual_logs ORDER BY year DESC, month DESC LIMIT 1');
    const [emp] = await q(`SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id
      WHERE e.is_active = 1 AND b.vacation_leave >= 6 AND b.sick_leave >= 4 AND b.force_leave >= 2
        AND NOT EXISTS (SELECT 1 FROM leave_applications l WHERE l.employee_id = e.id AND l.status <> 'Rejected' AND (l.inclusive_dates LIKE '%DEC%' OR l.date_to >= '2026-12-01')) -- free in December: duplicates are refused (docs/leave-day-guard)
      ORDER BY e.id LIMIT 1`);
    const [other] = await q('SELECT id FROM employees WHERE id <> ? ORDER BY id LIMIT 1', [emp.id]);
    const E = emp.id;
    const start = await bal(E);
    console.log(`employee #${E}  VL ${start.vacation_leave}  SL ${start.sick_leave}  FL ${start.force_leave}`);
    const apply = async (body) => {
      const r = await call('POST', '/leaves/apply', { employee_id: E, ...body });
      if (r.status !== 200) throw new Error('apply failed ' + JSON.stringify(r));
      return (await q('SELECT MAX(id) id FROM leave_applications WHERE employee_id = ?', [E]))[0].id;
    };
    const snap = async () => JSON.stringify({ b: await bal(E), l: await maxLedger(), c: await logCount(),
      a: await q('SELECT id, status, leave_type, num_days, with_pay FROM leave_applications WHERE employee_id = ? ORDER BY id', [E]),
      t: await q('SELECT id, status, equivalent_day, deducted_with_pay, period_text FROM tardy_deductions WHERE employee_id = ? ORDER BY id', [E]) });
    let r;

    // ---------- auth on the new check endpoints ----------
    for (const u of ['/leaves/1/details/check', '/tardy/1/details/check']) {
      r = await call('POST', u, {}, null);
      check(`auth: POST ${u} without token -> 401`, r.status === 401, r);
    }

    // ---------- #3 reason / inclusive dates left out -> saved as empty, not a server error ----------
    const p1 = await apply({ leave_type: 'Vacation Leave', date_from: '2026-12-21', date_to: '2026-12-21', num_days: 1, reason: 'orig', inclusive_dates: 'Dec 21, 2026' });
    r = await call('PUT', `/leaves/${p1}/details`, { leave_type: 'Sick Leave', date_from: '2026-12-21', date_to: '2026-12-21', num_days: 1 });
    let row = (await q('SELECT * FROM leave_applications WHERE id = ?', [p1]))[0];
    check('#3 PUT without reason / inclusive_dates -> 200, saved as NULL', r.status === 200 && row.reason === null && row.inclusive_dates === null && row.leave_type === 'Sick Leave', { status: r.status, data: r.data, reason: row.reason });

    // ---------- #7 impossible dates ----------
    let s0 = await snap();
    r = await call('PUT', `/leaves/${p1}/details`, { leave_type: 'Sick Leave', date_from: '2026-02-30', date_to: '2026-02-30', num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('#7 PUT with 2026-02-30 -> 400', r.status === 400 && /real calendar days/.test(r.data.error), r.data);
    r = await call('POST', `/leaves/${p1}/details/check`, { leave_type: 'Sick Leave', date_from: '2026-12-01', date_to: '2026-13-01', num_days: 1 });
    check('#7 check with month 13 -> 400', r.status === 400 && /real calendar days/.test(r.data.error), r.data);
    check('#7 nothing changed', (await snap()) === s0);

    // ---------- #1 approved leave: check runs against the balances after Undo ----------
    const fl = Number(start.force_leave);
    const a1 = await apply({ leave_type: 'Force Leave', date_from: '2026-12-22', date_to: '2026-12-22', num_days: fl, reason: 'fl', inclusive_dates: 'x' });
    r = await call('POST', '/leaves/approve', { application_id: a1 });
    check('setup: approve Force Leave using all FL -> 200', r.status === 200 && near((await bal(E)).force_leave, 0), r);
    s0 = await snap();
    r = await call('POST', `/leaves/${a1}/details/check`, { leave_type: 'Force Leave', date_from: '2026-12-22', date_to: '2026-12-22', num_days: fl, reason: 'x', inclusive_dates: 'x' });
    check(`#1 check: Force Leave ${fl} days OK (FL is given back by Undo first)`, r.status === 200 && r.data.ok === true, r.data);
    r = await call('POST', `/leaves/${a1}/details/check`, { leave_type: 'Force Leave', num_days: fl + 1, reason: 'x', inclusive_dates: 'DEC 22' });
    check(`#1 check: Force Leave ${fl + 1} days -> 400 Not enough credits`, r.status === 400 && /Not enough credits in Force Leave/.test(r.data.error), r.data);
    r = await call('POST', `/leaves/${a1}/details/check`, { leave_type: 'Vacation Leave', num_days: 0 });
    check('#1 check: 0 days -> 400', r.status === 400, r.data);
    check('#1 check is read-only: leave still Approved, balances, ledger and history unchanged', (await snap()) === s0);
    const rejId = await apply({ leave_type: 'Vacation Leave', date_from: '2026-12-28', date_to: '2026-12-28', num_days: 1, reason: 'r', inclusive_dates: 'x' });
    await call('POST', '/leaves/reject', { application_id: rejId });
    r = await call('POST', `/leaves/${rejId}/details/check`, { leave_type: 'Vacation Leave', num_days: 1 });
    check('check on a Rejected leave -> 400', r.status === 400 && /pending or approved/.test(r.data.error), r.data);
    r = await call('POST', '/leaves/999999999/details/check', { leave_type: 'Vacation Leave', num_days: 1 });
    check('check on a missing leave -> 404', r.status === 404, r.data);

    // ---------- #1 tardy: the review's scenario ----------
    await conn.query('UPDATE leave_balances SET vacation_leave = 0.5 WHERE employee_id = ?', [E]);
    r = await call('POST', '/tardy/deduct', { employee_id: E, equivalent_day: 2, period_text: 'DECEMBER 2026', remarks: 'late' });
    const tId = (await q('SELECT MAX(id) id FROM tardy_deductions WHERE employee_id = ?', [E]))[0].id;
    let t = (await q('SELECT * FROM tardy_deductions WHERE id = ?', [tId]))[0];
    check('setup: VL 0.5, deduct 2 -> only 0.5 taken from VL', r.status === 200 && near(t.deducted_with_pay, 0.5) && near((await bal(E)).vacation_leave, 0), { with_pay: t.deducted_with_pay });
    await conn.query('UPDATE leave_balances SET vacation_leave = 5 WHERE employee_id = ?', [E]);
    s0 = await snap();
    r = await call('POST', `/tardy/${tId}/details/check`, { equivalent_day: 2, period_text: '   ' });
    check('#1 tardy check with empty period -> 400 (app stops here, before Undo)', r.status === 400 && /Period is required/.test(r.data.error), r.data);
    r = await call('POST', `/tardy/${tId}/details/check`, { equivalent_day: -1, period_text: 'x' });
    check('#1 tardy check with -1 days -> 400', r.status === 400, r.data);
    check('#1 tardy: still Deducted with 0.5 from VL, VL 5, no ledger or history rows', (await snap()) === s0);
    r = await call('POST', `/tardy/${tId}/details/check`, { equivalent_day: 1, period_text: 'DECEMBER 2026' });
    check('tardy check with good values -> 200', r.status === 200 && r.data.ok === true, r.data);
    await conn.query('UPDATE leave_balances SET vacation_leave = ? WHERE employee_id = ?', [start.vacation_leave, E]);

    // ---------- closed month: check endpoints locked ----------
    if (acc) {
      const closedDate = `${acc.year}-${String(acc.month).padStart(2, '0')}-10 09:00:00`;
      const [la] = await conn.query(`INSERT INTO leave_applications (employee_id, leave_type, num_days, reason, inclusive_dates, status, applied_at) VALUES (?, 'Vacation Leave', 1, 'o', 'o', 'Pending Approval', ?)`, [E, closedDate]);
      r = await call('POST', `/leaves/${la.insertId}/details/check`, { leave_type: 'Sick Leave', num_days: 1 });
      check('closed month: leave check -> 400 Locked', r.status === 400 && /Locked/.test(r.data.error), r.data);
      const [ta] = await conn.query(`INSERT INTO tardy_deductions (employee_id, equivalent_day, period_text, status, deduction_date) VALUES (?, 0.1, 'old', 'Deducted', ?)`, [E, closedDate]);
      r = await call('POST', `/tardy/${ta.insertId}/details/check`, { equivalent_day: 0.2, period_text: 'x' });
      check('closed month: tardy check -> 400 Locked', r.status === 400 && /Locked/.test(r.data.error), r.data);
    }

    // ---------- #2 monetization reverse: month / year checked before anything is saved ----------
    r = await call('POST', '/monetization', { employee_id: E, vl_days: 1, sl_days: 1, month: 12, year: 2026 });
    const m1 = await maxLedger();
    check('setup: monetize VL 1 / SL 1 -> 200', r.status === 200, r);
    s0 = await snap();
    r = await call('POST', `/monetization/${m1}/reverse`, { vl_days: 1, sl_days: 0, month: 13, year: 2026 });
    check('#2 reverse with month 13 -> 400', r.status === 400 && /valid month/.test(r.data.error), r.data);
    r = await call('POST', `/monetization/${m1}/reverse`, { vl_days: 1, sl_days: 0, month: 12, year: 1999 });
    check('#2 reverse with year 1999 -> 400', r.status === 400 && /valid year/.test(r.data.error), r.data);
    r = await call('POST', `/monetization/${m1}/reverse`, { vl_days: 1, sl_days: 0 });
    check('#2 reverse without month / year -> 400', r.status === 400 && /valid month/.test(r.data.error), r.data);
    check('#2 nothing changed: not reversed, balances, ledger and history as before', (await snap()) === s0);
    r = await call('GET', '/monetization');
    check('#2 the monetization is still not marked corrected', r.data.find(x => x.id === m1)?.is_corrected === false);

    // ---------- #5 not-applied guard ----------
    r = await call('POST', `/monetization/${m1}/reverse`, { vl_days: 2, sl_days: 0, month: 11, year: 2026, correction_note: 'test' });
    check('reverse (new VL 2, November) -> 200', r.status === 200, r.data);
    let lg = await logs('MONETIZATION', m1);
    check('history after value is the period sent (NOVEMBER 2026)', lg.length === 1 && lg[0].after.period_text === 'NOVEMBER 2026' && lg[0].after.vl_days === '2', lg.map(x => x.after));
    r = await call('POST', `/corrections/monetization/${m1}/not-applied`, { reason: 'x' });
    check('#5 not-applied before anything was recorded again -> 409', r.status === 409, r.data);
    r = await call('POST', '/monetization', { employee_id: E, vl_days: 2, sl_days: 0, month: 11, year: 2026 });
    check('core monetize the NEW values -> 200', r.status === 200, r);
    r = await call('POST', `/corrections/monetization/${m1}/not-applied`, { reason: 'x' });
    check('#5 not-applied after the NEW values were recorded -> 409, no history row', r.status === 409 && (await logs('MONETIZATION', m1)).length === 1, r.data);

    r = await call('POST', '/monetization', { employee_id: E, vl_days: 1, sl_days: 1, month: 12, year: 2026 });
    const m3 = await maxLedger();
    r = await call('POST', `/monetization/${m3}/reverse`, { vl_days: 3, sl_days: 0, month: 12, year: 2026 });
    check('reverse a 2nd monetization -> 200', r.status === 200, r.data);
    r = await call('POST', '/monetization', { employee_id: E, vl_days: 1, sl_days: 1, month: 12, year: 2026 });
    check('core monetize the ORIGINAL values again -> 200', r.status === 200, r);
    r = await call('POST', `/corrections/monetization/${m3}/not-applied`, { reason: 'Network error' });
    lg = await logs('MONETIZATION', m3);
    check('#5 not-applied after the original was recorded again -> 200, row added', r.status === 200 && lg.length === 2 && /^Not applied: Network error/.test(lg[1].note), r.data);
    r = await call('POST', `/corrections/monetization/${m3}/not-applied`, { reason: 'again' });
    check('#5 not-applied a second time -> 409, no extra row', r.status === 409 && (await logs('MONETIZATION', m3)).length === 2, r.data);

    // ---------- #6 history matched by employee ----------
    r = await call('GET', '/corrections/summary');
    const srow = (r.data || []).find(x => x.record_type === 'LEAVE' && x.record_id === p1);
    check('#6 summary rows carry employee_id', r.status === 200 && srow && srow.employee_id === E && Number(srow.edits) === 1, srow);
    r = await call('GET', `/corrections/LEAVE/${p1}?employee_id=${E}`);
    check('#6 history for the right employee -> 1 row', r.status === 200 && r.data.length === 1, r.data && r.data.length);
    r = await call('GET', `/corrections/LEAVE/${p1}?employee_id=${other.id}`);
    check('#6 history for another employee (reused id) -> empty', r.status === 200 && r.data.length === 0, r.data && r.data.length);
    r = await call('GET', `/corrections/LEAVE/${p1}`);
    check('history without the filter still works (1 row)', r.status === 200 && r.data.length === 1, r.data && r.data.length);

    // ---------- #4 rollover pending (fake clock: next January) ----------
    r = await call('POST', '/tardy/undo', { tardy_id: tId });
    check('setup: undo the tardy -> 200', r.status === 200, r);
    fakeNow = new RealDate(now.getFullYear() + 1, 0, 5, 10, 0, 0).getTime();
    token = auth.createSession('admin');
    const [rs] = await q('SELECT COUNT(*) n FROM yearly_action_logs WHERE action_type="ROLLOVER" AND year = ?', [now.getFullYear()]);
    if (rs.n === 0) {
      r = await call('POST', `/tardy/${tId}/details/check`, { equivalent_day: 1, period_text: 'x' });
      check('#4 rollover pending: tardy check -> 400 Rollover Required', r.status === 400 && /Rollover Required/.test(r.data.error), r.data);
      r = await call('PUT', `/tardy/${tId}/details`, { equivalent_day: 1, period_text: 'x' });
      check('#4 rollover pending: tardy PUT -> 400 Rollover Required', r.status === 400 && /Rollover Required/.test(r.data.error), r.data);
      r = await call('POST', `/leaves/${p1}/details/check`, { leave_type: 'Sick Leave', num_days: 1 });
      check('rollover pending: leave check -> 400 Rollover Required', r.status === 400 && /Rollover Required/.test(r.data.error), r.data);
    } else console.log('SKIP rollover checks: rollover already done for', now.getFullYear());
    fakeNow = null;
    token = auth.createSession('admin');
    r = await call('PUT', `/tardy/${tId}/details`, { equivalent_day: 1, period_text: 'DEC 2026' });
    check('rollover done (today): tardy PUT -> 200', r.status === 200, r.data);
  } catch (e) {
    fail++; console.log('ERROR', e.stack);
  } finally {
    await conn.rollback();
    conn.release();
    const after = await fingerprint(db);
    check('database unchanged after rollback (fingerprint)', before === after);
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})();
