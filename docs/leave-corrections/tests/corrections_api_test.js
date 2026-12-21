// (Updated for docs/corrections-review-fixes: reverse now also needs month and year, as the app always sends.)
// API E2E for the leave-corrections endpoints (server/routes/corrections.js) + the core flows they are used with.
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
    maxIds: await q('SELECT (SELECT MAX(id) FROM leave_applications) a, (SELECT MAX(id) FROM ledger) l, (SELECT MAX(id) FROM tardy_deductions) t'),
    apps: await q('SELECT MD5(GROUP_CONCAT(CONCAT_WS("|",id,leave_type,num_days,status,date_from,date_to,reason) ORDER BY id)) h FROM leave_applications'),
    tardy: await q('SELECT MD5(GROUP_CONCAT(CONCAT_WS("|",id,equivalent_day,status,period_text,remarks) ORDER BY id)) h FROM tardy_deductions'),
  });
};

(async () => {
  const probe = (host) => new Promise(r => { const so = net.connect({ port: 5001, host }); so.on('connect', () => { so.destroy(); r(true); }); so.on('error', () => r(false)); setTimeout(() => { so.destroy(); r(false); }, 1500); });
  for (const h of ['127.0.0.1', '::1']) if (await probe(h)) { console.log('ABORT: something already listens on ' + h + ':5001'); process.exit(2); }
  process.env.PORT = '5001';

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
  const ledgerSince = (id, from) => q('SELECT id, transaction_type, leave_type, transaction_desc, vl_bal, sl_bal FROM ledger WHERE employee_id = ? AND id > ? ORDER BY id', [id, from]);

  try {
    const now = new RealDate();
    const [rollover] = await q('SELECT COUNT(*) n FROM yearly_action_logs WHERE action_type="ROLLOVER" AND year = ?', [now.getFullYear() - 1]);
    const [acc] = await q('SELECT year, month FROM accrual_logs ORDER BY year DESC, month DESC LIMIT 1');
    console.log('state: rollover for prev year done =', rollover.n > 0, ' latest closed month =', acc && `${acc.month}/${acc.year}`);

    const [emp] = await q(`SELECT e.id, e.full_name, b.* FROM employees e JOIN leave_balances b ON b.employee_id = e.id
      WHERE e.is_active = 1 AND b.vacation_leave >= 6 AND b.sick_leave >= 4 AND b.force_leave >= 2
        AND NOT EXISTS (SELECT 1 FROM leave_applications l WHERE l.employee_id = e.id AND l.status <> 'Rejected' AND (l.inclusive_dates LIKE '%DEC%' OR l.date_to >= '2026-12-01')) -- free in December: duplicates are refused (docs/leave-day-guard)
      ORDER BY e.id LIMIT 1`);
    if (!emp) throw new Error('no suitable employee');
    const E = emp.id;
    const start = await bal(E);
    console.log(`employee #${E}  VL ${start.vacation_leave}  SL ${start.sick_leave}  FL ${start.force_leave}  WOP ${start.leave_w_o_pay}`);

    // ---------- auth ----------
    for (const [m, u] of [['PUT', '/leaves/1/details'], ['PUT', '/tardy/1/details'], ['GET', '/monetization'], ['POST', '/monetization/1/reverse']]) {
      const r = await call(m, u, {}, null);
      check(`auth: ${m} ${u} without token -> 401`, r.status === 401, r);
    }

    // ---------- 1. Pending leave: edit details only ----------
    const apply = async (body) => {
      const r = await call('POST', '/leaves/apply', { employee_id: E, ...body });
      if (r.status !== 200) throw new Error('apply failed ' + JSON.stringify(r));
      return (await q('SELECT MAX(id) id FROM leave_applications WHERE employee_id = ?', [E]))[0].id;
    };
    const appId = await apply({ leave_type: 'Vacation Leave', date_from: '2026-12-21', date_to: '2026-12-22', num_days: 2, reason: 'orig', inclusive_dates: 'Dec 21-22, 2026' });
    const lBefore = await maxLedger();
    let r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Sick Leave', date_from: '2026-12-21', date_to: '2026-12-23', num_days: 3, reason: 'changed', inclusive_dates: 'Dec 21-23, 2026' });
    check('pending edit -> 200', r.status === 200, r);
    let row = (await q('SELECT * FROM leave_applications WHERE id = ?', [appId]))[0];
    check('pending edit: row updated, status/employee unchanged', row.leave_type === 'Sick Leave' && near(row.num_days, 3) && row.reason === 'changed' && row.inclusive_dates === 'Dec 21-23, 2026' && row.status === 'Pending Approval' && row.employee_id === E,
      { leave_type: row.leave_type, num_days: row.num_days, status: row.status });
    const b1 = await bal(E);
    check('pending edit: balances unchanged, no ledger row', near(b1.vacation_leave, start.vacation_leave) && near(b1.sick_leave, start.sick_leave) && (await maxLedger()) === lBefore);

    // validation (same rules as apply)
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Sick Leave', date_from: '2026-12-23', date_to: '2026-12-21', num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('validation: date_to < date_from -> 400', r.status === 400, r.data);
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Sick Leave', num_days: 0, reason: 'x', inclusive_dates: 'x' });
    check('validation: 0 days -> 400', r.status === 400, r.data);
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Nope Leave', num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('validation: unknown leave type -> 400', r.status === 400, r.data);
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Force Leave', num_days: Number(start.force_leave) + 1, reason: 'x', inclusive_dates: 'DEC 28' });
    check('validation: privilege over balance -> 400', r.status === 400 && /Not enough credits/.test(r.data.error), r.data);
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Sick Leave', date_from: '2026-12-20T16:00:00.000Z', date_to: null, num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('validation: ISO timestamp date -> 400 (not 500)', r.status === 400 && /YYYY-MM-DD/.test(r.data.error), r.data);
    r = await call('PUT', `/leaves/999999999/details`, { leave_type: 'Sick Leave', num_days: 1 });
    check('missing application -> 404', r.status === 404, r.data);
    row = (await q('SELECT * FROM leave_applications WHERE id = ?', [appId]))[0];
    check('failed validations left the row as it was', row.leave_type === 'Sick Leave' && near(row.num_days, 3));

    // ---------- 2. Approved leave: core Undo -> details -> core Approve ----------
    r = await call('POST', '/leaves/approve', { application_id: appId });
    check('approve (core) -> 200', r.status === 200, r);
    const afterApprove = await bal(E);
    check('approve: SL -3', near(afterApprove.sick_leave, Number(start.sick_leave) - 3), afterApprove.sick_leave);
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Vacation Leave', num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('details on an APPROVED leave -> 400 (must undo first)', r.status === 400, r.data);

    const lEdit = await maxLedger();
    r = await call('POST', '/leaves/undo', { application_id: appId });
    check('edit flow 1/3: core undo -> 200', r.status === 200, r);
    r = await call('PUT', `/leaves/${appId}/details`, { leave_type: 'Force Leave', date_from: '2026-12-21', date_to: '2026-12-21', num_days: 1, reason: 'now FL', inclusive_dates: 'Dec 21, 2026' });
    check('edit flow 2/3: details -> 200', r.status === 200, r);
    r = await call('POST', '/leaves/approve', { application_id: appId });
    check('edit flow 3/3: core approve -> 200', r.status === 200, r);
    const afterEdit = await bal(E);
    check('edited leave: SL back to start, FL -1, VL -1 (FL also deducts VL)',
      near(afterEdit.sick_leave, start.sick_leave) && near(afterEdit.force_leave, Number(start.force_leave) - 1) && near(afterEdit.vacation_leave, Number(start.vacation_leave) - 1),
      { vl: afterEdit.vacation_leave, sl: afterEdit.sick_leave, fl: afterEdit.force_leave });
    const lr = await ledgerSince(E, lEdit);
    check('ledger: UNDO, LEAVE, FL_VL rows', JSON.stringify(lr.map(x => x.transaction_type)) === '["UNDO","LEAVE","FL_VL"]', lr.map(x => x.transaction_type + ':' + x.transaction_desc));

    // leave card reflects it
    const card = await call('GET', `/employees/${E}/leave-card/${now.getFullYear()}`);
    const cardStr = JSON.stringify(card.data);
    check('leave card 200 and shows the re-approved FL row', card.status === 200 && /FL - 1|Force|Mandatory/.test(cardStr), card.status);

    // ---------- 3. Rejected leaves are not editable ----------
    const rejId = await apply({ leave_type: 'Vacation Leave', date_from: '2026-12-28', date_to: '2026-12-28', num_days: 1, reason: 'rej', inclusive_dates: 'Dec 28, 2026' });
    r = await call('POST', '/leaves/reject', { application_id: rejId });
    check('reject (core) -> 200', r.status === 200, r);
    r = await call('PUT', `/leaves/${rejId}/details`, { leave_type: 'Sick Leave', num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('details on a REJECTED leave -> 400', r.status === 400, r.data);

    // ---------- 4. Closed month lock (leave) ----------
    if (acc) {
      const closedDate = `${acc.year}-${String(acc.month).padStart(2, '0')}-10 09:00:00`;
      const [ins] = await conn.query(`INSERT INTO leave_applications (employee_id, leave_type, date_from, date_to, num_days, reason, inclusive_dates, status, applied_at)
        VALUES (?, 'Vacation Leave', NULL, NULL, 1, 'old', 'old', 'Pending Approval', ?)`, [E, closedDate]);
      r = await call('PUT', `/leaves/${ins.insertId}/details`, { leave_type: 'Sick Leave', num_days: 1, reason: 'x', inclusive_dates: 'x' });
      check('closed month: pending leave edit -> 400 Locked', r.status === 400 && /Locked/.test(r.data.error), r.data);
    }

    // ---------- 5. Tardy: core undo -> details -> core redo ----------
    const vlT = Number((await bal(E)).vacation_leave);
    r = await call('POST', '/tardy/deduct', { employee_id: E, equivalent_day: 0.5, period_text: 'DECEMBER 2026', remarks: 'late' });
    check('tardy deduct (core) -> 200', r.status === 200, r);
    const tId = (await q('SELECT MAX(id) id FROM tardy_deductions WHERE employee_id = ?', [E]))[0].id;
    r = await call('PUT', `/tardy/${tId}/details`, { equivalent_day: 0.25, period_text: 'DECEMBER 2026' });
    check('tardy details while Deducted -> 400', r.status === 400, r.data);
    const lT = await maxLedger();
    r = await call('POST', '/tardy/undo', { tardy_id: tId });
    check('tardy edit 1/3: core undo -> 200', r.status === 200, r);
    r = await call('PUT', `/tardy/${tId}/details`, { equivalent_day: 0, period_text: 'DECEMBER 2026' });
    check('tardy validation: 0 days -> 400', r.status === 400, r.data);
    r = await call('PUT', `/tardy/${tId}/details`, { equivalent_day: 0.25, period_text: '  ' });
    check('tardy validation: empty period -> 400', r.status === 400, r.data);
    r = await call('PUT', `/tardy/${tId}/details`, { equivalent_day: 0.25, period_text: 'DEC 1-15, 2026', remarks: 'corrected' });
    check('tardy edit 2/3: details -> 200', r.status === 200, r);
    r = await call('POST', '/tardy/redo', { tardy_id: tId });
    check('tardy edit 3/3: core redo -> 200', r.status === 200, r);
    const tRow = (await q('SELECT * FROM tardy_deductions WHERE id = ?', [tId]))[0];
    const vlAfterT = Number((await bal(E)).vacation_leave);
    check('tardy: row = 0.25 / new period / Deducted, VL = before - 0.25',
      near(tRow.equivalent_day, 0.25) && tRow.period_text === 'DEC 1-15, 2026' && tRow.remarks === 'corrected' && tRow.status === 'Deducted' && near(vlAfterT, vlT - 0.25),
      { eq: tRow.equivalent_day, status: tRow.status, vl: vlAfterT, expected: vlT - 0.25 });
    check('tardy ledger: UNDO then TARDY', JSON.stringify((await ledgerSince(E, lT)).map(x => x.transaction_type)) === '["UNDO","TARDY"]', (await ledgerSince(E, lT)).map(x => x.transaction_type));
    if (acc) {
      const closedDate = `${acc.year}-${String(acc.month).padStart(2, '0')}-10 09:00:00`;
      const [ins] = await conn.query(`INSERT INTO tardy_deductions (employee_id, equivalent_day, period_text, status, deduction_date) VALUES (?, 0.1, 'old', 'Undone', ?)`, [E, closedDate]);
      r = await call('PUT', `/tardy/${ins.insertId}/details`, { equivalent_day: 0.2, period_text: 'x' });
      check('closed month: tardy details -> 400 Locked', r.status === 400 && /Locked/.test(r.data.error), r.data);
    }

    // ---------- 6. Monetization: reverse -> core monetize ----------
    const bM = await bal(E);
    r = await call('POST', '/monetization', { employee_id: E, vl_days: 1, sl_days: 1, month: 12, year: 2026 });
    check('monetize VL1/SL1 (core) -> 200', r.status === 200, r);
    const mId = await maxLedger();
    r = await call('GET', '/monetization');
    let m = r.data.find(x => x.id === mId);
    check('GET /monetization lists it (vl 1, sl 1, open, not corrected)', r.status === 200 && m && m.vl === 1 && m.sl === 1 && !m.is_closed && !m.is_corrected && m.full_name, m);

    const tooMuch = Number(bM.vacation_leave) + 5;
    r = await call('POST', `/monetization/${mId}/reverse`, { vl_days: tooMuch, sl_days: 0, month: 12, year: 2026 });
    check('reverse with new VL > available -> 400, nothing changed', r.status === 400 && (await maxLedger()) === mId && near((await bal(E)).vacation_leave, Number(bM.vacation_leave) - 1), r.data);
    r = await call('POST', `/monetization/${mId}/reverse`, { vl_days: 0, sl_days: 0, month: 12, year: 2026 });
    check('reverse with 0/0 -> 400', r.status === 400, r.data);

    r = await call('POST', `/monetization/${mId}/reverse`, { vl_days: 2, sl_days: 0, month: 12, year: 2026 });
    check('reverse -> 200 restored {vl:1, sl:1}', r.status === 200 && r.data.restored.vl === 1 && r.data.restored.sl === 1, r.data);
    const bR = await bal(E);
    check('reverse: VL and SL back to before the monetization', near(bR.vacation_leave, bM.vacation_leave) && near(bR.sick_leave, bM.sick_leave));
    const corrRow = (await q('SELECT * FROM ledger WHERE id = ?', [await maxLedger()]))[0];
    check('reverse: MONETIZE_CORRECTED ledger row with ref', corrRow.transaction_type === 'MONETIZE_CORRECTED' && corrRow.transaction_desc === `MONETIZATION CORRECTED: Restored VL 1 / SL 1 (ref #${mId})` && near(corrRow.vl_bal, bM.vacation_leave), corrRow.transaction_desc);
    r = await call('POST', '/monetization', { employee_id: E, vl_days: 2, sl_days: 0, month: 12, year: 2026 });
    check('re-monetize VL2 (core) -> 200', r.status === 200, r);
    const m2 = await maxLedger();
    const bF = await bal(E);
    check('final: VL = before - 2, SL = before', near(bF.vacation_leave, Number(bM.vacation_leave) - 2) && near(bF.sick_leave, bM.sick_leave));
    r = await call('GET', '/monetization');
    check('list: old one corrected, new one not', r.data.find(x => x.id === mId).is_corrected === true && r.data.find(x => x.id === m2).is_corrected === false);
    r = await call('POST', `/monetization/${mId}/reverse`, { vl_days: 1, sl_days: 0, month: 12, year: 2026 });
    check('reverse an already corrected one -> 400', r.status === 400 && /already corrected/.test(r.data.error), r.data);
    r = await call('POST', `/monetization/${corrRow.id}/reverse`, { vl_days: 1, sl_days: 0, month: 12, year: 2026 });
    check('reverse a non-MONETIZED ledger row -> 400 not found', r.status === 400 && /not found/.test(r.data.error), r.data);

    const card2 = await call('GET', `/employees/${E}/leave-card/${now.getFullYear()}`);
    const s2 = JSON.stringify(card2.data);
    check('leave card shows the correction row', card2.status === 200 && s2.includes('MONETIZATION CORRECTED: Restored VL 1 / SL 1'), card2.status);

    if (acc) {
      const closedDate = `${acc.year}-${String(acc.month).padStart(2, '0')}-10 09:00:00`;
      const b = await bal(E);
      const [ins] = await conn.query(`INSERT INTO ledger (employee_id, transaction_desc, vl_bal, sl_bal, transaction_type, leave_type, action_date) VALUES (?, 'Monetization - VL 1', ?, ?, 'MONETIZED', 'VL', ?)`, [E, b.vacation_leave, b.sick_leave, closedDate]);
      r = await call('GET', '/monetization');
      check('list: closed-month monetization has is_closed', r.data.find(x => x.id === ins.insertId)?.is_closed === true);
      r = await call('POST', `/monetization/${ins.insertId}/reverse`, { vl_days: 1, sl_days: 0, month: 12, year: 2026 });
      check('closed month: reverse -> 400 Locked', r.status === 400 && /Locked/.test(r.data.error), r.data);
    }

    // ---------- 7. Rollover pending (fake clock: next January) ----------
    fakeNow = new RealDate(now.getFullYear() + 1, 0, 5, 10, 0, 0).getTime();
    token = auth.createSession('admin');
    const pId = await (async () => { const [ins] = await conn.query(`INSERT INTO leave_applications (employee_id, leave_type, num_days, reason, inclusive_dates, status, applied_at) VALUES (?, 'Vacation Leave', 1, 'jan', 'jan', 'Pending Approval', ?)`, [E, new RealDate(fakeNow)]); return ins.insertId; })();
    r = await call('PUT', `/leaves/${pId}/details`, { leave_type: 'Sick Leave', num_days: 1, reason: 'x', inclusive_dates: 'x' });
    check('rollover pending: leave edit -> 400 Rollover Required', r.status === 400 && /Rollover Required/.test(r.data.error), r.data);
    r = await call('POST', `/monetization/${m2}/reverse`, { vl_days: 1, sl_days: 0, month: 12, year: 2026 });
    check('rollover pending: monetization reverse -> 400 Rollover Required', r.status === 400 && /Rollover Required/.test(r.data.error), r.data);
    fakeNow = null;
    token = auth.createSession('admin');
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
