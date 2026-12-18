// API test for the rollover guards. Runs the REAL route files against the REAL database inside ONE
// transaction and always ROLLS BACK, then re-checks the database is exactly as before.
// usage: node rollover_api_test.js <server dir>
const path = require('path');
const serverDir = process.argv[2];
const db = require(path.join(serverDir, 'db'));
const express = require(path.join(serverDir, 'node_modules/express'));

let pass = 0, fail = 0;
// Fake clock for the test process only (routes read new Date()). The database keeps its real time.
const RealDate = Date;
const setClock = (iso) => {
  const offset = new RealDate(iso).getTime() - RealDate.now();
  global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); } static now() { return RealDate.now() + offset; } };
};
const realClock = () => { global.Date = RealDate; };
const check = (name, ok, info) => { if (ok) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, info !== undefined ? JSON.stringify(info) : ''); } };
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;

const fingerprint = async (c) => {
  const q = async (sql) => (await c.query(sql))[0][0];
  return JSON.stringify({
    apps: await q('SELECT COUNT(*) n, COALESCE(MAX(id),0) m FROM leave_applications'),
    ledger: await q('SELECT COUNT(*) n, COALESCE(MAX(id),0) m FROM ledger'),
    tardy: await q('SELECT COUNT(*) n, COALESCE(MAX(id),0) m FROM tardy_deductions'),
    logs: await q('SELECT COUNT(*) n FROM yearly_action_logs'),
    archive: await q('SELECT COUNT(*) n, COALESCE(SUM(vl_forwarded),0) v, COALESCE(SUM(sl_forwarded),0) s FROM yearly_credits_archive'),
    accrual: await q('SELECT COUNT(*) n FROM accrual_logs'),
    balances: await q('SELECT SUM(vacation_leave) vl, SUM(sick_leave) sl, SUM(forwarded_vl) fvl, SUM(forwarded_sl) fsl, SUM(special_leave+force_leave+wellness_leave+solo_parent_leave+maternity_leave+paternity_leave+special_benefits_for_women) priv FROM leave_balances'),
  });
};

(async () => {
  const before = await fingerprint(db);
  const conn = await db.getConnection();
  await conn.beginTransaction();
  const wrapper = new Proxy(conn, { get(t, p) {
    if (p === 'commit' || p === 'release') return async () => {};
    if (p === 'beginTransaction') return async () => { await t.query('SAVEPOINT sp'); };
    if (p === 'rollback') return async () => { await t.query('ROLLBACK TO SAVEPOINT sp'); };
    const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; } });
  const realExecute = db.execute, realQuery = db.query, realGet = db.getConnection;
  db.execute = (...a) => conn.execute(...a);
  db.query = (...a) => conn.query(...a);
  db.getConnection = async () => wrapper;

  const app = express(); app.use(express.json());
  for (const r of ['leaves', 'tardy', 'monetization', 'accrual', 'leaveCard']) app.use(require(path.join(serverDir, 'routes', r)));
  const server = app.listen(0); const port = server.address().port;
  const call = async (method, u, body) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
  const post = (u, b) => call('POST', u, b), get = (u) => call('GET', u);
  const bal = async (id) => (await conn.execute('SELECT * FROM leave_balances WHERE employee_id=?', [id]))[0][0];
  const count = async (sql, p) => (await conn.execute(sql, p))[0][0].n;
  let year = new Date().getFullYear();

  try {
    // Make the current month open for filing inside the transaction (only if credits were generated)
    const audit0 = (await get('/api/system/audit')).body;
    if (audit0.pendingAccrual === false) {
      await conn.execute('DELETE FROM accrual_logs WHERE month = ? AND year = ?', [audit0.month, audit0.year]);
      console.log('(this month already generated: hidden inside the transaction so filing is open)');
    }
    const [[emp]] = await conn.execute(`SELECT b.employee_id id FROM leave_balances b JOIN employees e ON e.id=b.employee_id
      WHERE e.is_active=1 AND b.vacation_leave >= 5 AND b.sick_leave >= 5 ORDER BY e.id LIMIT 1`);
    const id = emp.id;
    console.log('test employee', id, '| server year', year);

    console.log('\nA. Rollover done (normal state): everything works as before');
    const a1 = (await get('/api/system/audit')).body;
    check('A1 audit: rollover not pending', a1.pendingRollover === false, a1);
    let b0 = await bal(id);
    const ap = await post('/api/leaves/apply', { employee_id: id, leave_type: 'Vacation Leave', num_days: 1, inclusive_dates: 'TEST ROLLOVER', reason: 'test', date_from: null, date_to: null });
    check('A2 file a leave -> 200', ap.status === 200, ap);
    const [[appRow]] = await conn.execute("SELECT id FROM leave_applications WHERE employee_id=? AND inclusive_dates='TEST ROLLOVER' ORDER BY id DESC LIMIT 1", [id]);
    check('A2 leave saved as Pending Approval', !!appRow);
    const td = await post('/api/tardy/deduct', { employee_id: id, equivalent_day: 0.125, period_text: 'TEST', remarks: 'test' });
    let b1 = await bal(id);
    check('A3 tardy deduct -> 200', td.status === 200, td);
    check('A3 VL reduced by exactly 0.125', near(b0.vacation_leave - b1.vacation_leave, 0.125), [b0.vacation_leave, b1.vacation_leave]);
    const mo = await post('/api/monetization', { employee_id: id, vl_days: 0.5, sl_days: 0.25, month: 12, year });
    let b2 = await bal(id);
    check('A4 monetization -> 200', mo.status === 200, mo);
    check('A4 VL -0.5 and SL -0.25 exactly', near(b1.vacation_leave - b2.vacation_leave, 0.5) && near(b1.sick_leave - b2.sick_leave, 0.25), [b1, b2].map(b => [b.vacation_leave, b.sick_leave]));

    console.log('\nA5. Rollover year check');
    for (const y of [year, year + 1]) {
      const r = await post('/api/accrual/rollover', { from_year: y, to_year: y + 1 });
      check(`A5 rollover from ${y} refused (400, not ended)`, r.status === 400 && /can only be rolled over after it ends/.test(r.body.error), r);
    }
    const bad = await post('/api/accrual/rollover', { from_year: 'abc', to_year: 1 });
    check('A5 rollover with invalid year refused', bad.status === 400 && /valid source year/.test(bad.body.error), bad);
    const logsBefore = await count('SELECT COUNT(*) n FROM yearly_action_logs');
    const none = await post('/api/accrual/rollover', { from_year: year - 1, to_year: year });
    check(`A5 rollover ${year - 1} refused: no employee existed in ${year - 1} (prevents a repeat of Dec 18)`, none.status === 400 && /Nothing to roll over for/.test(none.body.error), none);
    check('A5 refused rollovers changed nothing', (await count('SELECT COUNT(*) n FROM yearly_action_logs')) === logsBefore && (await count("SELECT COUNT(*) n FROM ledger WHERE transaction_type='ROLLOVER'")) === 0);

    setClock(`${year + 1}-01-05T09:00:00`);
    year = year + 1;
    console.log(`\nB. Clock set to January 5, ${year}: the admin has not run the ${year - 1} rollover yet`);
    const b1a = (await get('/api/system/audit')).body;
    check('B1 audit: rollover pending', b1a.pendingRollover === true && b1a.prevYear === year - 1, b1a);
    const appsBefore = await count('SELECT COUNT(*) n FROM leave_applications WHERE employee_id=?', [id]);
    const bp = await post('/api/leaves/apply', { employee_id: id, leave_type: 'Vacation Leave', num_days: 1, inclusive_dates: 'TEST BLOCKED', reason: 'test', date_from: null, date_to: null });
    check('B2 file a leave -> 400 Rollover Required', bp.status === 400 && /^Rollover Required: Filing a leave/.test(bp.body.error), bp);
    check('B2 no leave saved', (await count('SELECT COUNT(*) n FROM leave_applications WHERE employee_id=?', [id])) === appsBefore);
    b0 = await bal(id);
    const tardyBefore = await count('SELECT COUNT(*) n FROM tardy_deductions WHERE employee_id=?', [id]);
    const bt = await post('/api/tardy/deduct', { employee_id: id, equivalent_day: 0.125, period_text: 'TEST', remarks: 'test' });
    check('B3 tardy deduct -> 400 Rollover Required', bt.status === 400 && /^Rollover Required: Deducting for tardy/.test(bt.body.error), bt);
    check('B3 no tardy row, VL unchanged', (await count('SELECT COUNT(*) n FROM tardy_deductions WHERE employee_id=?', [id])) === tardyBefore && near((await bal(id)).vacation_leave, b0.vacation_leave));
    const bm = await post('/api/monetization', { employee_id: id, vl_days: 0.5, sl_days: 0, month: 12, year });
    check('B4 monetization -> 400 Rollover Required', bm.status === 400 && /^Rollover Required: Monetizing VL \/ SL/.test(bm.body.error), bm);
    check('B4 VL/SL unchanged', near((await bal(id)).vacation_leave, b0.vacation_leave) && near((await bal(id)).sick_leave, b0.sick_leave));
    const bg = await post('/api/accrual/generate', { month: 1, year });
    const early = await post('/api/accrual/rollover', { from_year: year, to_year: year + 1 });
    check(`B5 rollover ${year} (not ended) still refused`, early.status === 400 && /after it ends/.test(early.body.error), early);
    const old = await post('/api/accrual/rollover', { from_year: year - 2, to_year: year - 1 });
    check(`B5 rollover ${year - 2} refused: no employee existed then`, old.status === 400 && /Nothing to roll over for/.test(old.body.error), old);
    check('B5 generate credits -> refused by the existing check (unchanged)', bg.status >= 400 && /Yearly Rollover for/.test(bg.body.error), bg);

    console.log('\nB6-B8. Still allowed while pending (old-year work)');
    const apr = await post('/api/leaves/approve', { application_id: appRow.id });
    const b3 = await bal(id);
    check('B6 approve the leave filed earlier -> 200', apr.status === 200, apr);
    check('B6 VL reduced by exactly 1', near(b0.vacation_leave - b3.vacation_leave, 1), [b0.vacation_leave, b3.vacation_leave]);
    const und = await post('/api/leaves/undo', { application_id: appRow.id });
    check('B7 undo approval -> 200, VL restored', und.status === 200 && near((await bal(id)).vacation_leave, b0.vacation_leave), und);
    const [[tRow]] = await conn.execute("SELECT id FROM tardy_deductions WHERE employee_id=? AND period_text='TEST' ORDER BY id DESC LIMIT 1", [id]);
    const tu = await post('/api/tardy/undo', { tardy_id: tRow.id });
    check('B8 undo tardy deduction -> 200, VL +0.125', tu.status === 200 && near((await bal(id)).vacation_leave - b0.vacation_leave, 0.125), tu);

    console.log(`\nB9. Run the ${year - 1} rollover while pending`);
    const pre = await bal(id);
    const allBefore = (await conn.query('SELECT b.*, e.sex FROM leave_balances b JOIN employees e ON e.id=b.employee_id WHERE e.is_active=1'))[0];
    const inactiveBefore = JSON.stringify((await conn.query('SELECT b.* FROM leave_balances b JOIN employees e ON e.id=b.employee_id WHERE e.is_active=0 ORDER BY b.employee_id'))[0]);
    const ro = await post('/api/accrual/rollover', { from_year: year - 1, to_year: year });
    const post9 = await bal(id);
    check('B9 rollover -> 200', ro.status === 200, ro);
    check('B9 forwarded VL/SL = balances at that moment', near(post9.forwarded_vl, pre.vacation_leave) && near(post9.forwarded_sl, pre.sick_leave), [pre.vacation_leave, post9.forwarded_vl]);
    check('B9 VL/SL balances not reset', near(post9.vacation_leave, pre.vacation_leave) && near(post9.sick_leave, pre.sick_leave));
    check('B9 privileges reset (Force 5, Special 3, Wellness 5)', near(post9.force_leave, 5) && near(post9.special_leave, 3) && near(post9.wellness_leave, 5));
    const arch = (await conn.execute('SELECT * FROM yearly_credits_archive WHERE employee_id=? AND year=?', [id, year - 1]))[0][0];
    check(`B9 archive row ${year - 1} = forwarded`, arch && near(arch.vl_forwarded, pre.vacation_leave) && near(arch.sl_forwarded, pre.sick_leave), arch);
    const allAfter = new Map((await conn.query('SELECT * FROM leave_balances'))[0].map(b => [b.employee_id, b]));
    const archAll = new Map((await conn.query('SELECT * FROM yearly_credits_archive WHERE year = ?', [year - 1]))[0].map(a => [a.employee_id, a]));
    const badEmp = [];
    for (const b of allBefore) {
      const a = allAfter.get(b.employee_id), x = archAll.get(b.employee_id);
      const ok = near(a.forwarded_vl, b.vacation_leave) && near(a.forwarded_sl, b.sick_leave) && near(a.vacation_leave, b.vacation_leave) && near(a.sick_leave, b.sick_leave)
        && near(a.special_leave, 3) && near(a.force_leave, 5) && near(a.wellness_leave, 5) && near(a.solo_parent_leave, 7) && near(a.maternity_leave, 105)
        && near(a.paternity_leave, b.sex === 'Male' ? 7 : 0) && near(a.special_benefits_for_women, 30)
        && x && near(x.vl_forwarded, b.vacation_leave) && near(x.sl_forwarded, b.sick_leave);
      if (!ok) badEmp.push(b.employee_id);
    }
    check(`B9 all ${allBefore.length} active employees: forwarded = balance, VL/SL kept, privileges reset, archive row saved`, badEmp.length === 0 && allBefore.length > 0, badEmp.slice(0, 5));
    check('B9 archived (inactive) employees untouched', JSON.stringify((await conn.query('SELECT b.* FROM leave_balances b JOIN employees e ON e.id=b.employee_id WHERE e.is_active=0 ORDER BY b.employee_id'))[0]) === inactiveBefore);
    check(`B9 one ledger "Yearly Initialization (${year - 1} -> ${year})" row per active employee`, (await count("SELECT COUNT(*) n FROM ledger WHERE transaction_type='ROLLOVER' AND transaction_desc LIKE ?", [`Yearly Initialization (${year - 1} -> ${year})%`])) === allBefore.length);
    const card = await get(`/api/employees/${encodeURIComponent(id)}/leave-card/${year}`);
    check(`B9 ${year} leave card starts from the ${year - 1} forwarded balance`, card.status === 200 && near(card.body.startingBalance.vl, pre.vacation_leave) && near(card.body.startingBalance.sl, pre.sick_leave), card.body.startingBalance);
    const twice = await post('/api/accrual/rollover', { from_year: year - 1, to_year: year });
    check(`B9 rollover ${year - 1} a second time -> existing "already completed" check`, twice.status === 400 && /already been completed/.test(twice.body.error), twice);
    const after = (await get('/api/system/audit')).body;
    check('B10 audit: rollover no longer pending', after.pendingRollover === false, after);
    const ok = await post('/api/leaves/apply', { employee_id: id, leave_type: 'Vacation Leave', num_days: 1, inclusive_dates: 'TEST AFTER', reason: 'test', date_from: null, date_to: null });
    check('B10 filing works again -> 200', ok.status === 200, ok);
    const ok2 = await post('/api/tardy/deduct', { employee_id: id, equivalent_day: 0.125, period_text: 'TEST2', remarks: 'test' });
    check('B10 tardy deduct works again -> 200', ok2.status === 200, ok2);
    const ok3 = await post('/api/monetization', { employee_id: id, vl_days: 0.5, sl_days: 0, month: 1, year });
    check('B10 monetization works again -> 200', ok3.status === 200, ok3);
    const ga = await bal(id);
    const g = await post('/api/accrual/generate', { month: 1, year });
    const gb = await bal(id);
    check(`B11 generate January ${year} credits -> 200, VL/SL +1.25 exactly`, g.status === 200 && near(gb.vacation_leave - ga.vacation_leave, 1.25) && near(gb.sick_leave - ga.sick_leave, 1.25), [g, ga.vacation_leave, gb.vacation_leave]);
  } catch (e) { fail++; console.error('TEST ERROR', e); }
  finally {
    realClock();
    await conn.rollback(); conn.release(); server.close();
    db.execute = realExecute; db.query = realQuery; db.getConnection = realGet;
    const afterFp = await fingerprint(db);
    check('ROLLBACK: database identical to before the test', before === afterFp, { before, afterFp });
    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})();
