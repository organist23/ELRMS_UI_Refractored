// UI E2E for docs/settings-review-fixes: Settings (About, Database backup messages), real screens in headless Chrome.
// Real server in-process on :5001, real database in ONE transaction that is always rolled back.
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

  
  fs.rmSync(`${out}/chrome-prof-settings`, { recursive: true, force: true });
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--disable-gpu', '--remote-debugging-port=9358', `--user-data-dir=${out}/chrome-prof-settings`, '--window-size=1500,1000', 'about:blank']);
  let target;
  for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch('http://127.0.0.1:9358/json')).json()).find(t => t.type === 'page'); } catch { await sleep(250); } }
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
    await go('#/settings', 3000);
    const tabs = await js(`[...document.querySelectorAll('.settings-tab-btn')].map(b => b.textContent.trim())`);
    check('Settings tabs: General, Database, Holidays, About', JSON.stringify(tabs) === '["General","Database","Holidays","About"]', tabs); // Holidays: docs/leave-day-guard
    check('opens on Database as before', await js(`!!document.querySelector('.settings-section h2') && document.querySelector('.settings-section h2').textContent.trim() === 'Database Management'`));
    await js(`(() => { [...document.querySelectorAll('.settings-tab-btn')].find(b => b.textContent.trim() === 'About').click(); return true; })()`); await sleep(1200);
    await shot('about_tab');
    await js(`(() => { document.querySelector('.dev-system').scrollIntoView({ block: 'start' }); return true; })()`); await sleep(400);
    await shot('about_system');
    const a = await js(`(() => { const img = document.querySelector('.dev-photo'); return {
      name: document.querySelector('.dev-name')?.textContent, title: document.querySelector('.dev-title')?.textContent,
      href: document.querySelector('.dev-email')?.getAttribute('href'), target: document.querySelector('.dev-email')?.getAttribute('target'), imgOk: !!img && img.complete && img.naturalWidth > 0, alt: img?.alt,
      text: document.querySelector('.settings-content').textContent.replace(/\\s+/g, ' ') }; })()`);
    check('About: name, title, photo loaded', a.name === 'Keiphil P. Guimba' && a.title === 'Software Developer' && a.imgOk && /Keiphil/.test(a.alt), { name: a.name, imgOk: a.imgOk });
    const appHref = await js(`[...document.querySelectorAll('.dev-copy')].find(e => /Email app/.test(e.textContent))?.getAttribute('href')`);
    check('#5 "Email app" option opens the computer\'s email app (mailto with subject)', appHref === 'mailto:guimbakeiphil23@gmail.com?subject=ELRMS%20inquiry', appHref);
    check('About: email opens Gmail compose (To + Subject) in a new window', a.href === 'https://mail.google.com/mail/?view=cm&fs=1&to=guimbakeiphil23%40gmail.com&su=ELRMS%20inquiry' && a.target === '_blank', a.href);
    check('About: OJT at HRMO, March to May 2026, About Me and system purpose shown',
      /HRMO/.test(a.text) && /March to May 2026/.test(a.text) && /About Me/.test(a.text) && /About the System/.test(a.text) && /Goal/.test(a.text) && /What it does/.test(a.text) && /Yearly rollover/.test(a.text) && /who changed it and why/.test(a.text), a.text.slice(0, 200));
    await cmd('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: 'http://localhost:5173' });
    await js(`(() => { window.__copied = null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; document.querySelector('button.dev-copy').click(); return true; })()`); await sleep(800);
    const copyToast = await js(`[...document.querySelectorAll('.toast-item')].map(t => t.textContent.trim()).join(' | ')`);
    const clip = await js(`window.__copied`);
    check('Copy button copies the address and confirms', /copied to the clipboard/.test(copyToast) && clip === 'guimbakeiphil23@gmail.com', { copyToast, clip });
    await js(`(() => { [...document.querySelectorAll('.settings-tab-btn')].find(b => b.textContent.trim() === 'General').click(); return true; })()`); await sleep(1500);
    await shot('general_tab');
    check('General tab still shows Server Status and Version', await js(`/Server Status/.test(document.querySelector('.settings-content').textContent) && /ELRMS v2\\.1\\.0/.test(document.querySelector('.settings-content').textContent)`));
    await js(`(() => { [...document.querySelectorAll('.settings-tab-btn')].find(b => b.textContent.trim() === 'Database').click(); return true; })()`); await sleep(1000);
    await shot('database_tab');
    const btn = await js(`getComputedStyle(document.querySelector('.btn-minimal')).backgroundColor`);
    check('Database buttons use the theme green', btn === 'rgb(96, 124, 60)', btn);
    await cmd('Browser.setDownloadBehavior', { behavior: 'deny' });
    await js(`(() => { [...document.querySelectorAll('.btn-minimal')].find(b => /Backup Database/.test(b.textContent)).click(); return true; })()`);
    const toastsNow = () => js(`[...document.querySelectorAll('.toast-item')].map(t => t.textContent.trim()).join(' | ')`);
    const toastList = () => js(`[...document.querySelectorAll('.toast-item')].map(t => t.textContent.trim())`);
    // waits for a NEW toast matching re (more matches than before) and returns its text
    const waitToast = async (re, before = 0) => { let l = []; for (let i = 0; i < 30; i++) { l = (await toastList()).filter(t => re.test(t)); if (l.length > before) return l[l.length - 1]; await sleep(300); } return ''; };
    const countToast = async (re) => (await toastList()).filter(t => re.test(t)).length;
    let bt = await waitToast(/Backup file prepared/);
    check('#1 browser: backup message no longer claims "downloaded successfully"; says check Downloads', /Backup file prepared\. Check your Downloads folder\./.test(bt) && !/downloaded successfully/.test(bt), bt);
    // desktop app simulated: window.electronAPI.onDownloadDone as preload.js provides it
    const backupDesktop = async (result) => {
      const askBefore = await countToast(/Choose where to save/);
      const doneRe = result.state === 'completed' ? /backup saved/ : /not saved/;
      const doneBefore = await countToast(doneRe);
      await js(`(() => { window.__revoked = 0; if (!window.__wrapped) { const r = URL.revokeObjectURL.bind(URL); URL.revokeObjectURL = (u) => { window.__revoked++; r(u); }; window.__wrapped = true; }
        window.__stopped = false; window.electronAPI = { onDownloadDone: (cb) => { window.__dl = cb; return () => { window.__stopped = true; }; } };
        [...document.querySelectorAll('.btn-minimal')].find(b => /Backup Database/.test(b.textContent)).click(); return true; })()`);
      const first = await waitToast(/Choose where to save/, askBefore);
      await sleep(500);
      const revokedBefore = await js('window.__revoked');
      await js(`window.__dl(${JSON.stringify(result)}); true`);
      const after = await waitToast(doneRe, doneBefore);
      return { first, revokedBefore, after, revokedAfter: await js('window.__revoked'), stopped: await js('window.__stopped') };
    };
    let d = await backupDesktop({ state: 'cancelled', filename: 'elrms_backup.sql' });
    check('#1 desktop: asks where to save, then "not saved: the save was cancelled" (no false success)', /Choose where to save the backup file/.test(d.first) && /Backup not saved: the save was cancelled/.test(d.after) && !/backup saved/.test(d.after), d);
    check('#2 desktop: the file address is kept until the save ends, then released once; listener removed', d.revokedBefore === 0 && d.revokedAfter === 1 && d.stopped === true, d);
    d = await backupDesktop({ state: 'completed', filename: 'elrms_backup_2026-12-19.sql' });
    check('#1 desktop: after the file is written -> "Database backup saved: <file>"', /Database backup saved: elrms_backup_2026-12-19\.sql/.test(d.after), d);
    d = await backupDesktop({ state: 'interrupted', filename: 'x.sql' });
    check('#1 desktop: write failed -> error message', /could not be written/.test(d.after), d);
    await js('delete window.electronAPI; true');

    check('Database tab still shows Backup and Annual Maintenance', await js(`/Data Backup/.test(document.querySelector('.settings-content').textContent) && /Annual Maintenance/.test(document.querySelector('.settings-content').textContent)`));
    await cmd('Emulation.setDeviceMetricsOverride', { width: 700, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    await js(`(() => { [...document.querySelectorAll('.settings-tab-btn')].find(b => b.textContent.trim() === 'About').click(); return true; })()`); await sleep(1000);
    await shot('about_tab_narrow');
    const cen = await js(`(() => { const card = document.querySelector('.dev-card').getBoundingClientRect(); const mid = (r) => (r.left + r.right) / 2;
      const row = document.querySelector('.dev-email-row'); const kids = [...row.children].map(c => c.getBoundingClientRect());
      const rowMid = (Math.min(...kids.map(k => k.left)) + Math.max(...kids.map(k => k.right))) / 2;
      const h = document.querySelector('.dev-card .dev-heading'); const hr = h.firstChild ? (() => { const rg = document.createRange(); rg.selectNodeContents(h); return rg.getBoundingClientRect(); })() : h.getBoundingClientRect();
      return { card: Math.round(mid(card)), row: Math.round(rowMid), heading: Math.round(mid(hr)), photo: Math.round(mid(document.querySelector('.dev-photo').getBoundingClientRect())) }; })()`);
    check('#6 narrow window: photo, email row and About Me heading are all centred', [cen.row, cen.heading, cen.photo].every(x => Math.abs(x - cen.card) <= 4), cen);
    check('no sideways scroll at 700px', await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`), await js(`[document.documentElement.scrollWidth, window.innerWidth]`));
    check('no browser errors', errors.length === 0, errors);
    check('no write calls made', posts.length === 0, posts);
    check('backup requests answered 200 (read-only GET)', gets.filter(u => u.startsWith('/system/backup')).length === 4 && !statuses.some(c => c >= 400), { backups: gets.filter(u => u.startsWith('/system/backup')).length, bad: statuses.filter(c => c >= 400) });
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
