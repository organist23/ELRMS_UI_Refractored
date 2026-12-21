// UI E2E for the code-review fixes (docs/corrections-review-fixes): check before Undo, honest messages,
// monetization "no answer" path, history matched by employee. Based on correction_log_ui_test.js.
// Real server (server/index.js) in-process, REAL database inside ONE transaction that is always ROLLED BACK,
// real app screens (Vite :5173) in headless Chrome. A fake server clock is used for the rollover-lock check.
// usage: node ledger_compact2_test.js <scratch dir>. Test server runs on :5001 (the user's own app keeps :5000); the browser's API calls are redirected to :5001.
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn } = require('child_process');
const serverDir = 'C:/Users/Admin/Desktop/ELRMS_UI_Enhanced/ELRMS_refractor/server';
const out = process.argv[2];
process.chdir(serverDir);

// fake clock (server side only), off unless fakeNow is set
const RealDate = Date; let fakeNow = null;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length === 0 && fakeNow !== null) super(fakeNow); else super(...a); }
  static now() { return fakeNow ?? RealDate.now(); }
}
global.Date = FakeDate;

const db = require(path.join(serverDir, 'db'));
const auth = require(path.join(serverDir, 'helpers/auth'));
let emp; const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)}`); if (ok && info !== undefined) console.log('      ', JSON.stringify(info)); };

const fingerprint = async (c) => {
  const q = async (sql) => JSON.stringify((await c.query(sql))[0]);
  return JSON.stringify({
    counts: await q('SELECT (SELECT COUNT(*) FROM leave_applications) a, (SELECT COUNT(*) FROM ledger) l, (SELECT COUNT(*) FROM tardy_deductions) t, (SELECT COUNT(*) FROM employees) e, (SELECT COUNT(*) FROM accrual_logs) ac, (SELECT COUNT(*) FROM yearly_action_logs) y, (SELECT COUNT(*) FROM yearly_credits_archive) ar'),
    sums: await q('SELECT SUM(vacation_leave) vl, SUM(sick_leave) sl, SUM(forwarded_vl) f, SUM(special_leave+force_leave+wellness_leave+solo_parent_leave) p FROM leave_balances'),
    accrual: await q('SELECT * FROM accrual_logs ORDER BY id'),
    maxIds: await q('SELECT (SELECT MAX(id) FROM leave_applications) a, (SELECT MAX(id) FROM ledger) l, (SELECT MAX(id) FROM correction_log) c'),
    corrections: await q('SELECT COUNT(*) n FROM correction_log'),
  });
};

(async () => {
  const probe = (host) => new Promise(r => { const so = net.connect({ port: 5001, host }); so.on('connect', () => { so.destroy(); r(true); }); so.on('error', () => r(false)); setTimeout(() => { so.destroy(); r(false); }, 1500); });
  for (const h of ['127.0.0.1', '::1']) if (await probe(h)) { console.log('ABORT: something already listens on ' + h + ':5001'); process.exit(2); }
  process.env.PORT = '5001';
  const [[ct]] = await db.query("SELECT COUNT(*) n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'correction_log'");
  if (!ct.n) { console.log('ABORT: correction_log does not exist yet; start the app once so the migration creates it'); process.exit(2); }
  const http = require('http'); const origCreate = http.createServer; let hits = 0; const hitList = [];
  http.createServer = (...a) => { const sv = origCreate(...a); sv.on('request', (rq) => { hits++; hitList.push(rq.method + ' ' + rq.url.split('?')[0]); }); return sv; };

  const before = await fingerprint(db);
  const conn = await db.getConnection();
  await conn.beginTransaction();
  const wrapper = new Proxy(conn, { get(t, p) {
    if (p === 'commit' || p === 'release') return async () => {};
    if (p === 'beginTransaction') return async () => { await t.query('SAVEPOINT sp'); };
    if (p === 'rollback') return async () => { await t.query('ROLLBACK TO SAVEPOINT sp'); };
    const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; } });
  const real = { execute: db.execute, query: db.query, getConnection: db.getConnection };
  db.execute = (...a) => conn.execute(...a);
  db.query = (...a) => conn.query(...a);
  db.getConnection = async () => wrapper;
  require(path.join(serverDir, 'index.js'));
  await sleep(1500);

  
  fs.rmSync(`${out}/chrome-prof-review`, { recursive: true, force: true });
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--disable-gpu', '--remote-debugging-port=9355', `--user-data-dir=${out}/chrome-prof-review`, '--window-size=1500,1000', 'about:blank']);
  let target;
  for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch('http://127.0.0.1:9355/json')).json()).find(t => t.type === 'page'); } catch { await sleep(250); } }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let dropNextMonetize = false; let dropped = 0;
  let id = 0; const waits = {}; const errors = []; const statuses = []; const posts = []; const gets = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Fetch.requestPaused' && dropNextMonetize && d.params.request.method === 'POST' && /\/api\/monetization$/.test(d.params.request.url)) { dropNextMonetize = false; dropped++; cmd('Fetch.failRequest', { requestId: d.params.requestId, errorReason: 'ConnectionReset' }); return; }
    if (d.method === 'Fetch.requestPaused') { cmd('Fetch.continueRequest', { requestId: d.params.requestId, url: d.params.request.url.replace('://localhost:5000/', '://127.0.0.1:5001/') }); }
    if (d.method === 'Network.requestWillBeSent' && d.params.request.url.includes(':5000/api')) {
      const u = d.params.request.url.split('/api')[1];
      if (d.params.request.method === 'POST' || d.params.request.method === 'PUT' || d.params.request.method === 'DELETE') posts.push({ m: d.params.request.method, u, body: d.params.request.postData });
      if (d.params.request.method === 'GET') gets.push(u);
    }
    if (d.method === 'Network.responseReceived' && d.params.response.url.includes(':5000/api')) statuses.push(d.params.response.status);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value || a.description).join(' '));
    if (waits[d.id]) { waits[d.id](d); delete waits[d.id]; }
  };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waits[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
  const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
  const go = async (hash, wait = 2500) => { await js(`location.hash = '${hash}'; true`); await sleep(wait); };
  const bar = () => js(`(() => { const g = document.querySelector('.no-print.flex-between > div'); if (!g) return null;
    return [...g.children].map(c => c.tagName === 'BUTTON' ? 'BTN:' + c.textContent.trim() : (c.querySelector('select') ? 'YEAR' : c.tagName)); })()`);
  const encBtn = `[...document.querySelectorAll('.no-print.flex-between button')].find(b => /Encode Leave Application|Rollover Required/.test(b.textContent))`;
  const modalText = () => js(`document.querySelector('.modal-content')?.textContent.replace(/\\s+/g, ' ').trim() || null`);
  const setVal = (sel, v) => js(`(() => { const el = ${sel}; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, '${v}'); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const fillAndSubmit = async () => {
    await setVal(`document.querySelectorAll('.modal-content input[type=date]')[0]`, '2026-12-21'); await sleep(150);
    await setVal(`document.querySelectorAll('.modal-content input[type=date]')[1]`, '2026-12-22'); await sleep(150);
    await setVal(`document.querySelector('.modal-content textarea')`, 'E2E test leave'); await sleep(150);
    await js(`(() => { document.querySelector('.modal-content button[type=submit]').click(); return true; })()`); await sleep(2500);
  };
  const openFromEmployees = async () => {
    await go('#/employees', 2500);
    await setVal(`document.querySelector('input[placeholder^="Search by ID"]')`, String(emp.id)); await sleep(1800);
    await js(`(() => { [...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes('${emp.full_name.replace(/'/g, "\\'")}')).click(); return true; })()`); await sleep(800);
    await js(`(() => { [...document.querySelectorAll('.premium-card button')].find(b => b.textContent.trim() === 'Encode Leave Application').click(); return true; })()`); await sleep(1200);
  };

  try {
    await cmd('Page.enable'); await cmd('Network.enable'); await cmd('Runtime.enable');
    await cmd('Fetch.enable', { patterns: [{ urlPattern: '*://localhost:5000/*', requestStage: 'Request' }] });
    await cmd('Page.navigate', { url: 'http://localhost:5173/' }); await sleep(1500);
    await js(`localStorage.setItem('admin_user', JSON.stringify({ username: 'admin', token: '${auth.createSession('admin')}' })); true`);
    await cmd('Page.reload'); await sleep(3000);
    const q = (sql, p) => conn.query(sql, p).then(r => r[0]);
    const bal = async (id) => (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [id]))[0];
    const tok = auth.createSession('admin');
    const call = async (method, url, body) => { const r = await fetch('http://127.0.0.1:5001/api' + url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
    const [E0] = await q(`SELECT e.id, e.full_name FROM employees e JOIN leave_balances b ON b.employee_id = e.id
      WHERE e.is_active = 1 AND b.vacation_leave >= 6 AND b.sick_leave >= 4 AND b.force_leave >= 2
        AND NOT EXISTS (SELECT 1 FROM leave_applications l WHERE l.employee_id = e.id AND l.status <> 'Rejected' AND (l.inclusive_dates LIKE '%DEC%' OR l.date_to >= '2026-12-01')) -- free in December: duplicates are refused (docs/leave-day-guard)
      ORDER BY e.id LIMIT 1`);
    emp = E0; const E = E0.id;
    const start = await bal(E);
    // test data (all rolled back): one pending, one approved, one tardy, one monetization
    await call('POST', '/leaves/apply', { employee_id: E, leave_type: 'Vacation Leave', date_from: '2026-12-21', date_to: '2026-12-21', num_days: 1, reason: 'UI pending', inclusive_dates: 'DEC 21' });
    const pendId = (await q('SELECT MAX(id) id FROM leave_applications WHERE employee_id = ?', [E]))[0].id;
    await call('POST', '/leaves/apply', { employee_id: E, leave_type: 'Vacation Leave', date_from: '2026-12-22', date_to: '2026-12-23', num_days: 2, reason: 'UI approved', inclusive_dates: 'DEC 22-23' });
    const apprId = (await q('SELECT MAX(id) id FROM leave_applications WHERE employee_id = ?', [E]))[0].id;
    await call('POST', '/leaves/approve', { application_id: apprId });
    await call('POST', '/tardy/deduct', { employee_id: E, equivalent_day: 0.5, period_text: 'DECEMBER 2026', remarks: 'UI tardy' });
    const tId = (await q('SELECT MAX(id) id FROM tardy_deductions WHERE employee_id = ?', [E]))[0].id;
    await call('POST', '/monetization', { employee_id: E, vl_days: 1, sl_days: 1, month: 12, year: 2026 });
    const mId = (await q("SELECT MAX(id) id FROM ledger WHERE employee_id = ? AND transaction_type = 'MONETIZED'", [E]))[0].id;
    const [acc] = await q('SELECT year, month FROM accrual_logs ORDER BY year DESC, month DESC LIMIT 1');
    const closedDate = `${acc.year}-${String(acc.month).padStart(2, '0')}-10 09:00:00`;
    const [cl] = await conn.query(`INSERT INTO leave_applications (employee_id, leave_type, num_days, reason, inclusive_dates, status, applied_at) VALUES (?, 'Vacation Leave', 1, 'UI closed', 'NOV 10', 'Pending Approval', ?)`, [E, closedDate]);
    const afterSetup = await bal(E);
    posts.length = 0;

    const card = (title) => `[...document.querySelectorAll('.approval-queue .premium-card')].find(c => c.querySelector('h3')?.textContent.trim() === '${title}')`;
    const rowWith = (title, text) => `[...(${card(title)}).querySelectorAll('tbody tr')].find(r => r.textContent.includes('${text}'))`;
    const clickEdit = async (title, text) => { await js(`(() => { ${rowWith(title, text)}.querySelector('.queue-edit-btn').click(); return true; })()`); await sleep(1500); };
    const confirmYes = async () => { await sleep(500); await js(`(() => { [...document.querySelectorAll('.modal-content button')].find(b => b.textContent.trim() === 'Confirm Action').click(); return true; })()`); await sleep(3000); };
    const submit = async () => { await js(`(() => { document.querySelector('.modal-content button[type=submit]').click(); return true; })()`); };
    const historyLink = (title, text) => js(`(() => { const b = ${rowWith(title, text)}?.querySelector('.queue-history-btn'); return b ? b.textContent.trim() : null; })()`);
    const openHistory = async (title, text) => { await js(`(() => { ${rowWith(title, text)}.querySelector('.queue-history-btn').click(); return true; })()`); await sleep(1500); };
    const historyText = () => js(`document.querySelector('.correction-history')?.textContent.replace(/\\s+/g, ' ').trim() || null`);
    const closeHistory = async () => { await js(`(() => { [...document.querySelectorAll('.correction-history button')].find(b => b.textContent.trim() === 'Close').click(); return true; })()`); await sleep(500); };
    const reasonInput = `[...document.querySelectorAll('.modal-content .form-group')].find(g => /Reason for Correction/.test(g.textContent))?.querySelector('input')`;
    const toasts = () => js(`[...document.querySelectorAll('.toast-item')].map(t => t.textContent.trim())`);

    await go('#/leaves', 3500);
    await setVal(`document.querySelector('.approval-queue header input')`, String(E)); await sleep(1500);
    const titles = await js(`[...document.querySelectorAll('.approval-queue .premium-card h3')].map(h => h.textContent.trim())`);
    check('Approval Queue has the new Monetizations list', JSON.stringify(titles) === '["Pending Requests","Processed Leaves","Tardy Deductions","Monetizations"]', titles);
    const editCells = await js(`({
      pending: !!${rowWith('Pending Requests', 'DEC 21')}.querySelector('.queue-edit-btn'),
      closed: { edit: !!${rowWith('Pending Requests', 'NOV 10')}.querySelector('.queue-edit-btn'), note: ${rowWith('Pending Requests', 'NOV 10')}.textContent.includes('Month closed') },
      approved: !!${rowWith('Processed Leaves', 'DEC 22-23')}.querySelector('.queue-edit-btn'),
      rejectedEdit: [...(${card('Processed Leaves')}).querySelectorAll('tbody tr')].filter(r => r.textContent.includes('Rejected') && r.querySelector('.queue-edit-btn')).length,
      tardy: !!${rowWith('Tardy Deductions', 'UI tardy')}.querySelector('.queue-edit-btn'),
      undoneTardyEdit: [...(${card('Tardy Deductions')}).querySelectorAll('tbody tr')].filter(r => r.textContent.includes('UNDONE') && r.querySelector('.queue-edit-btn')).length,
      mon: !!${rowWith('Monetizations', 'VL: 1')}.querySelector('.queue-edit-btn'),
      monCount: (${card('Monetizations')}).querySelector('.queue-count')?.textContent.trim()
    })`);
    check('no History links before any correction', (await js(`document.querySelectorAll('.approval-queue .queue-history-btn').length`)) === 0);
    check('Edit shows on open pending / approved / deducted / monetization; not on closed-month, rejected or undone rows',
      editCells.pending && !editCells.closed.edit && editCells.closed.note && editCells.approved && editCells.rejectedEdit === 0 && editCells.tardy && editCells.undoneTardyEdit === 0 && editCells.mon, editCells);
    await shot('rev_queue');

    // ---- 1. pending: change the reason
    await clickEdit('Pending Requests', 'DEC 21');
    let mt = await modalText();
    check('pending Edit opens "Edit Leave Application" filled in', /Edit Leave Application/.test(mt) && /Save Changes/.test(mt) && await js(`document.querySelector('.modal-content textarea').value`) === 'UI pending' && await js(`document.querySelectorAll('.modal-content input[type=date]')[0].value`) === '2026-12-21', mt.slice(0, 160));
    await shot('rev_modal_pending');
    check('edit form has the optional "Reason for Correction" field', await js(`!!(${reasonInput})`));
    await setVal(`document.querySelector('.modal-content textarea')`, 'UI pending changed'); await sleep(200);
    await setVal(reasonInput, 'Employee changed the reason'); await sleep(200);
    await submit(); await sleep(3000);
    let row = (await q('SELECT * FROM leave_applications WHERE id = ?', [pendId]))[0];
    check('pending saved: reason changed, still pending, balances unchanged', row.reason === 'UI pending changed' && row.status === 'Pending Approval' && near((await bal(E)).vacation_leave, afterSetup.vacation_leave), { reason: row.reason, status: row.status });

    check('History (1) link appears on the edited pending leave', (await historyLink('Pending Requests', 'DEC 21')) === 'History (1)', await historyLink('Pending Requests', 'DEC 21'));
    await openHistory('Pending Requests', 'DEC 21');
    let ht = await historyText();
    check('History window: old -> new reason, by admin, edited while Pending Approval, the reason given',
      /Correction History/.test(ht) && /by admin/.test(ht) && /edited while Pending Approval/.test(ht) && /ReasonUI pending→UI pending changed/.test(ht) && /Reason: Employee changed the reason/.test(ht), ht);
    await shot('rev_history_pending');
    check('#6 History window asks for this employee only (?employee_id=)', gets.some(u => u === `/corrections/LEAVE/${pendId}?employee_id=${encodeURIComponent(E)}`), gets.filter(u => u.startsWith('/corrections/')));
    await closeHistory();

    // ---- 2. approved: VL 2 days -> Sick Leave
    posts.length = 0;
    await clickEdit('Processed Leaves', 'DEC 22-23');
    mt = await modalText();
    check('approved Edit explains that old days are returned and new days deducted', /old days are returned and the new days are deducted/.test(mt), mt.slice(0, 200));
    await setVal(`document.querySelector('.modal-content select')`, 'Sick Leave'); await sleep(200);
    await submit(); await sleep(4000);
    row = (await q('SELECT * FROM leave_applications WHERE id = ?', [apprId]))[0];
    let b = await bal(E);
    check('approved saved as Sick Leave: approved again, VL +2, SL -2', row.leave_type === 'Sick Leave' && row.status === 'Approved' && near(b.vacation_leave, Number(afterSetup.vacation_leave) + 2) && near(b.sick_leave, Number(afterSetup.sick_leave) - 2), { type: row.leave_type, status: row.status, vl: b.vacation_leave, sl: b.sick_leave });
    check('approved edit used the core actions in order', JSON.stringify(posts.filter(p => p.u.startsWith('/leaves') && p.u !== '/leaves/day-check').map(p => p.m + ' ' + p.u)) === JSON.stringify([`POST /leaves/${apprId}/details/check`, 'POST /leaves/undo', `PUT /leaves/${apprId}/details`, 'POST /leaves/approve']), posts.map(p => p.m + ' ' + p.u));

    // ---- 3. approved edit that is refused (Force Leave 6 days > 5): only the read-only check is sent, nothing is undone
    //      (updated for docs/corrections-review-fixes)
    posts.length = 0;
    const bBefore = await bal(E);
    await clickEdit('Processed Leaves', 'DEC 22-23');
    await setVal(`document.querySelector('.modal-content select')`, 'Force Leave'); await sleep(200);
    await setVal(`document.querySelector('.modal-content input[placeholder="SEPT 8, 27, 28-29"]')`, 'DEC 1-7'); await sleep(300);
    await submit();
    let t3 = [];
    for (let i = 0; i < 40 && !t3.some(t => /Nothing was changed|could not/.test(t)); i++) { await sleep(200); t3 = await toasts(); }
    await sleep(1000);
    row = (await q('SELECT * FROM leave_applications WHERE id = ?', [apprId]))[0];
    b = await bal(E);
    check('refused edit: error says nothing was changed; leave still Approved Sick Leave 2 days, balances untouched',
      t3.some(t => /Not enough credits in Force Leave.*Nothing was changed/.test(t)) && row.status === 'Approved' && row.leave_type === 'Sick Leave' && near(row.num_days, 2) && near(b.sick_leave, bBefore.sick_leave) && near(b.vacation_leave, bBefore.vacation_leave) && near(b.force_leave, bBefore.force_leave),
      { toasts: t3, status: row.status, type: row.leave_type, days: row.num_days });
    check('refused edit sent only the check (no Undo Approval, no Approve)', JSON.stringify(posts.filter(p => p.u.startsWith('/leaves') && p.u !== '/leaves/day-check').map(p => p.m + ' ' + p.u.replace(/\d+/, 'ID'))) === JSON.stringify(['POST /leaves/ID/details/check']), posts.map(p => p.m + ' ' + p.u));
    if (await js(`!!document.querySelector('.modal-content')`)) { await js(`(() => { [...document.querySelectorAll('.modal-content button')].find(b => b.textContent.trim() === 'Cancel').click(); return true; })()`); await sleep(500); }

    await sleep(1500);
    check('approved leave: History (1), the refused edit added no history', (await historyLink('Processed Leaves', 'DEC 22-23')) === 'History (1)', await historyLink('Processed Leaves', 'DEC 22-23'));
    await openHistory('Processed Leaves', 'DEC 22-23');
    ht = await historyText();
    check('History window: Vacation Leave -> Sick Leave, edited while Approved', /edited while Approved/.test(ht) && /Leave typeVacation Leave→Sick Leave/.test(ht), ht);
    await shot('rev_history_approved');
    await closeHistory();

    // ---- 4. tardy 0.5 -> 0.25
    posts.length = 0;
    const vlT = Number((await bal(E)).vacation_leave);
    await clickEdit('Tardy Deductions', 'UI tardy');
    mt = await modalText();
    check('tardy Edit opens "Edit Tardy Deduction" filled in, VL shown includes the 0.5', /Edit Tardy Deduction/.test(mt) && await js(`document.querySelector('.modal-content input[type=number]').value`) === '0.5' && mt.includes((vlT + 0.5).toFixed(3)), mt.slice(0, 200));
    await shot('rev_modal_tardy');
    await setVal(`document.querySelector('.modal-content input[type=number]')`, '0.25'); await sleep(200);
    await setVal(reasonInput, 'Wrong minutes encoded'); await sleep(200);
    await submit(); await confirmYes();
    const tRow = (await q('SELECT * FROM tardy_deductions WHERE id = ?', [tId]))[0];
    check('tardy saved: 0.25 deducted, VL +0.25', near(tRow.equivalent_day, 0.25) && tRow.status === 'Deducted' && near((await bal(E)).vacation_leave, vlT + 0.25), { eq: tRow.equivalent_day, status: tRow.status });
    check('tardy edit used undo -> details -> redo', JSON.stringify(posts.map(p => p.m + ' ' + p.u)) === JSON.stringify([`POST /tardy/${tId}/details/check`, 'POST /tardy/undo', `PUT /tardy/${tId}/details`, 'POST /tardy/redo']), posts.map(p => p.m + ' ' + p.u));

    await openHistory('Tardy Deductions', 'UI tardy');
    ht = await historyText();
    check('tardy History: Equivalent day 0.5 -> 0.25, edited while Deducted, reason', /edited while Deducted/.test(ht) && /Equivalent day0\.5→0\.25/.test(ht) && /Reason: Wrong minutes encoded/.test(ht), ht);
    await closeHistory();

    // ---- 4b. tardy edit refused: December closed while the form is open -> only the check is sent
    posts.length = 0;
    const tBefore = (await q('SELECT * FROM tardy_deductions WHERE id = ?', [tId]))[0];
    const vlB = Number((await bal(E)).vacation_leave);
    const ledB = (await q('SELECT MAX(id) m FROM ledger'))[0].m;
    await clickEdit('Tardy Deductions', 'UI tardy');
    const [acIns] = await conn.query('INSERT INTO accrual_logs (month, year) VALUES (12, 2026)');
    await setVal(`document.querySelector('.modal-content input[type=number]')`, '1'); await sleep(200);
    await submit(); await sleep(800);
    if (await js(`!!document.querySelector('.modal-content')`) && await js(`[...document.querySelectorAll('.modal-content button')].some(b => b.textContent.trim() === 'Confirm Action')`)) await confirmYes();
    let t4 = [];
    for (let i = 0; i < 30 && !t4.some(t => /Nothing was changed/.test(t)); i++) { await sleep(200); t4 = await toasts(); }
    const tAfter = (await q('SELECT * FROM tardy_deductions WHERE id = ?', [tId]))[0];
    check('#1 tardy edit refused: message says nothing was changed', t4.some(t => /Locked.*Nothing was changed/.test(t)), t4);
    check('#1 tardy edit refused: only the check was sent (no Undo Deduction, no Redo)', JSON.stringify(posts.map(p => p.m + ' ' + p.u)) === JSON.stringify([`POST /tardy/${tId}/details/check`]), posts.map(p => p.m + ' ' + p.u));
    check('#1 tardy edit refused: still Deducted 0.25, VL and ledger unchanged',
      tAfter.status === 'Deducted' && near(tAfter.equivalent_day, tBefore.equivalent_day) && near(tAfter.deducted_with_pay, tBefore.deducted_with_pay) && near((await bal(E)).vacation_leave, vlB) && (await q('SELECT MAX(id) m FROM ledger'))[0].m === ledB,
      { status: tAfter.status, eq: tAfter.equivalent_day });
    await conn.query('DELETE FROM accrual_logs WHERE id = ?', [acIns.insertId]);
    if (await js(`!!document.querySelector('.modal-content')`)) { await js(`(() => { [...document.querySelectorAll('.modal-content button')].find(b => b.textContent.trim() === 'Cancel').click(); return true; })()`); await sleep(500); }
    await cmd('Page.reload'); await sleep(3500); // lists were refreshed while December was closed
    await setVal(`document.querySelector('.approval-queue header input')`, String(E)); await sleep(1500);

    // ---- 5. monetization VL1/SL1 -> VL2/SL0
    posts.length = 0;
    const bM = await bal(E);
    await clickEdit('Monetizations', 'VL: 1');
    mt = await modalText();
    check('monetization Edit opens "Edit Monetization" filled in', /Edit Monetization/.test(mt) && await js(`[...document.querySelectorAll('.modal-content input[type=number]')].map(i => i.value).join('/')`) === '1/1' && await js(`document.querySelector('.modal-content select').value`) === '12', mt.slice(0, 200));
    await shot('rev_modal_monetize');
    await setVal(`document.querySelectorAll('.modal-content input[type=number]')[0]`, '2'); await sleep(150);
    await setVal(`document.querySelectorAll('.modal-content input[type=number]')[1]`, ''); await sleep(150);
    await setVal(reasonInput, 'Only VL approved'); await sleep(150);
    await submit(); await confirmYes();
    b = await bal(E);
    check('monetization saved: VL -1 more, SL +1 back', near(b.vacation_leave, Number(bM.vacation_leave) - 1) && near(b.sick_leave, Number(bM.sick_leave) + 1), { vl: b.vacation_leave, sl: b.sick_leave });
    check('monetization edit used reverse -> monetize', JSON.stringify(posts.map(p => p.m + ' ' + p.u)) === JSON.stringify([`POST /monetization/${mId}/reverse`, 'POST /monetization']), posts.map(p => p.m + ' ' + p.u));
    const monRows = await js(`[...(${card('Monetizations')}).querySelectorAll('tbody tr')].map(r => r.textContent.replace(/\\s+/g, ' ').trim())`);
    check('list: old one shows "Corrected" (no Edit), new one VL 2 / SL 0 has Edit', monRows.some(t => /VL: 1\s*SL: 1\s*Corrected/.test(t)) && monRows.some(t => /VL: 2\s*SL: 0\s*Edit/.test(t)), monRows);
    await shot('rev_queue_after');
    check('the corrected monetization row has History (1)', (await historyLink('Monetizations', 'Corrected')) === 'History (1)', await historyLink('Monetizations', 'Corrected'));
    await openHistory('Monetizations', 'Corrected');
    ht = await historyText();
    check('monetization History: VL 1 -> 2, SL 1 -> 0, reason', /VL days1→2/.test(ht) && /SL days1→0/.test(ht) && /Reason: Only VL approved/.test(ht), ht);
    await shot('rev_history_monetization');
    await closeHistory();
    const rows = await q('SELECT record_type, changed_by FROM correction_log WHERE employee_id = ? ORDER BY id', [E]);
    const rowH = await js(`[...document.querySelectorAll('.approval-queue tbody tr')].filter(r => r.querySelector('.queue-history-btn')).map(r => { const b = r.querySelector('.queue-history-btn').getBoundingClientRect(); const e = r.querySelector('.queue-edit-btn, .btn-undo, .btn-primary'); return { h: Math.round(r.getBoundingClientRect().height), sameLine: e ? Math.abs((b.top + b.bottom) / 2 - (e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2) < 6 : true }; })`);
    check('rows with a History link stay one line (link beside the buttons)', rowH.length >= 3 && rowH.every(x => x.sameLine && x.h <= 48), rowH);
    check('database: 4 history rows (pending, approved, tardy, monetization), refused edits added none', JSON.stringify(rows.map(r => r.record_type)) === JSON.stringify(['LEAVE', 'LEAVE', 'TARDY', 'MONETIZATION']) && rows.every(r => r.changed_by === 'admin'), rows);

    // ---- 5b. #2 monetization edit, connection lost after the reversal: nothing recorded twice
    posts.length = 0;
    const bN = await bal(E);
    const monCountB = (await q("SELECT COUNT(*) n FROM ledger WHERE employee_id = ? AND transaction_type = 'MONETIZED'", [E]))[0].n;
    await clickEdit('Monetizations', 'VL: 2');
    await setVal(`document.querySelectorAll('.modal-content input[type=number]')[0]`, '1'); await sleep(150);
    dropNextMonetize = true;
    await submit(); await confirmYes();
    let t5 = [];
    for (let i = 0; i < 30 && !t5.some(t => /Check the Monetizations list/.test(t)); i++) { await sleep(200); t5 = await toasts(); }
    b = await bal(E);
    check('#2 lost connection: the admin is told to check the Monetizations list', t5.some(t => /not known whether the new monetization was recorded.*Check the Monetizations list/.test(t)), t5);
    check('#2 lost connection: no second monetize and no not-applied call (only reverse + the lost monetize)',
      dropped === 1 && JSON.stringify(posts.map(p => p.m + ' ' + p.u.replace(/\d+/, 'ID'))) === JSON.stringify(['POST /monetization/ID/reverse', 'POST /monetization']), posts.map(p => p.m + ' ' + p.u));
    check('#2 lost connection: reversal kept (VL +2 back), no new monetization recorded',
      near(b.vacation_leave, Number(bN.vacation_leave) + 2) && (await q("SELECT COUNT(*) n FROM ledger WHERE employee_id = ? AND transaction_type = 'MONETIZED'", [E]))[0].n === monCountB, { vl: b.vacation_leave });
    if (await js(`!!document.querySelector('.modal-content')`)) { await js(`(() => { [...document.querySelectorAll('.modal-content button')].find(b => b.textContent.trim() === 'Cancel').click(); return true; })()`); await sleep(500); }

    // ---- 6. leave card shows the changes
    await go(`#/employees/${encodeURIComponent(E)}/leave-card`, 4000);
    const cardText = await js(`document.body.textContent`);
    check('leave card shows the correction rows', /MONETIZATION CORRECTED/i.test(cardText) && /UNDO APPROVAL/i.test(cardText), null);
    await shot('rev_leave_card');

    const apiCalls = gets.length + posts.length;
    check('every API call reached the test server (none went to your running app)', hits >= apiCalls - dropped && apiCalls > 0, { apiCalls, hits, dropped });
    const bad = statuses.filter(c => c < 200 || c >= 300);
    check('only the expected refused calls failed (Force Leave check, tardy check in a closed month -> 400)', bad.length === 2 && bad.every(c => c === 400), bad);
    check('no browser errors', errors.filter(e => !/status code 400|Network Error|ERR_/.test(e)).length === 0, errors);
  } catch (e) { fail++; console.error('TEST ERROR', e.stack); }
  finally {
    fakeNow = null;
    await conn.rollback(); conn.release();
    Object.assign(db, real);
    const after = await fingerprint(db);
    check('ROLLBACK: database identical to before the test', before === after);
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  chrome.kill(); process.exit(fail ? 1 : 0);
})();
