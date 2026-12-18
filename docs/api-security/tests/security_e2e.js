// End-to-end security test. Starts the REAL server entry (server/index.js: CORS, auth check, every route)
// on port 5000 against the REAL database inside ONE transaction that is always ROLLED BACK, then drives
// the real app screens (Vite on :5173) in headless Chrome. Temporary test admins exist only inside the
// transaction. Afterwards the database is compared with its state before the test.
// usage: node security_e2e.js <server dir> <scratch dir> <get_before.json>   (dev backend must be stopped)
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { spawn } = require('child_process');
const [serverDir, out, beforeFile] = process.argv.slice(2);
const db = require(path.join(serverDir, 'db'));
const bcrypt = require(path.join(serverDir, 'node_modules/bcrypt'));
const auth = require(path.join(serverDir, 'helpers/auth'));

let pass = 0, fail = 0;
const check = (name, ok, info) => { if (ok) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, info !== undefined ? JSON.stringify(info).slice(0, 400) : ''); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const BASE = 'http://127.0.0.1:5000/api';
const USER = 'e2e_security_test', PASSWORD = 'Test-Pass-123', LOCKUSER = 'e2e_lock_test';

const fingerprint = async (c) => {
  const q = async (sql) => JSON.stringify((await c.query(sql))[0]);
  return JSON.stringify({
    admins: await q('SELECT id, username, password FROM admin_users ORDER BY id'),
    counts: await q('SELECT (SELECT COUNT(*) FROM leave_applications) a, (SELECT COUNT(*) FROM ledger) l, (SELECT COUNT(*) FROM tardy_deductions) t, (SELECT COUNT(*) FROM employees) e, (SELECT COUNT(*) FROM accrual_logs) ac, (SELECT COUNT(*) FROM yearly_action_logs) y, (SELECT COUNT(*) FROM yearly_credits_archive) ar'),
    sums: await q('SELECT SUM(vacation_leave) vl, SUM(sick_leave) sl, SUM(forwarded_vl) f, SUM(special_leave+force_leave+wellness_leave+solo_parent_leave) p FROM leave_balances'),
    maxIds: await q('SELECT (SELECT MAX(id) FROM leave_applications) a, (SELECT MAX(id) FROM ledger) l'),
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
  const real = { execute: db.execute, query: db.query, getConnection: db.getConnection };
  db.execute = (...a) => conn.execute(...a);
  db.query = (...a) => conn.query(...a);
  db.getConnection = async () => wrapper;

  // SAFETY: nothing else may be listening on port 5000 (any address), or requests could reach a
  // server outside this test's transaction. Abort before sending anything.
  const probe = (host) => new Promise(r => { const so = net.connect({ port: 5000, host }); so.on('connect', () => { so.destroy(); r(true); }); so.on('error', () => r(false)); setTimeout(() => { so.destroy(); r(false); }, 1500); });
  const lanAddr = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
  for (const h of ['127.0.0.1', '::1', ...(lanAddr ? [lanAddr.address] : [])]) {
    if (await probe(h)) { console.log('ABORT: something is already listening on ' + h + ':5000. Nothing was sent.'); await conn.rollback(); conn.release(); process.exit(2); }
  }
  console.log('Safety check: port 5000 free on 127.0.0.1, ::1' + (lanAddr ? ', ' + lanAddr.address : ''));
  await conn.execute('INSERT INTO admin_users (username, password) VALUES (?, ?), (?, ?)', [USER, await bcrypt.hash(PASSWORD, 10), LOCKUSER, await bcrypt.hash(PASSWORD, 10)]);
  process.env.PORT = '5000';
  require(path.join(serverDir, 'index.js'));       // the real server, as the app starts it
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/ping'); break; } catch { await sleep(200); } }

  const call = async (method, u, { token, body, headers = {} } = {}) => {
    const r = await fetch(BASE + u, { method, headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text, headers: r.headers };
  };
  const login = (username, password) => call('POST', '/login', { body: { username, password } });
  let chrome;

  try {
    console.log('S1. Only this device can connect');
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
    const tryConnect = (host) => new Promise(r => { const s = net.connect(5000, host); s.on('connect', () => { s.destroy(); r('connected'); }); s.on('error', (e) => r(e.code)); setTimeout(() => { s.destroy(); r('timeout'); }, 2000); });
    check('S1 127.0.0.1:5000 accepts connections', (await tryConnect('127.0.0.1')) === 'connected');
    check('S1 [::1]:5000 refuses connections (only this test server, on 127.0.0.1)', (await tryConnect('::1')) !== 'connected');
    if (lan) check(`S1 network address ${lan.address}:5000 refuses connections`, (await tryConnect(lan.address)) !== 'connected', await tryConnect(lan.address));
    else console.log('  (no network card with an IPv4 address: network check not applicable)');

    console.log('\nS2. Every API route refuses requests without a login session');
    const routes = [];
    for (const f of fs.readdirSync(path.join(serverDir, 'routes'))) {
      const src = fs.readFileSync(path.join(serverDir, 'routes', f), 'utf8');
      for (const m of src.matchAll(/router\.(get|post|put|delete|patch)\('([^']+)'/g)) routes.push([m[1].toUpperCase(), m[2]]);
    }
    const PUBLIC = ['POST /api/login', 'GET /api/ping', 'PUT /api/auth/reset-password'];
    const fp0 = await fingerprint(conn);
    const leaks = [];
    let protectedCount = 0;
    for (const [method, p] of routes) {
      if (PUBLIC.includes(`${method} ${p}`)) continue;
      protectedCount++;
      const u = p.replace('/api', '').replace(':id', '062').replace(':year', '2026');
      for (const token of [null, 'not-a-token', 'a'.repeat(64)]) {
        const r = await call(method, u, { token, body: method === 'GET' ? undefined : { employee_id: '062', application_id: 1, tardy_id: 1, month: 12, year: 2026, from_year: 2025, to_year: 2026 } });
        if (r.status !== 401) leaks.push(`${method} ${p} token=${token} -> ${r.status}`);
      }
    }
    check(`S2 all ${protectedCount} protected routes answer 401 with no / bad / unknown token (${protectedCount * 3} requests)`, leaks.length === 0 && protectedCount === routes.length - 3, leaks);
    check('S2 the refused requests changed nothing in the database', (await fingerprint(conn)) === fp0);
    const bk = await call('GET', '/system/backup');
    check('S2 database backup download refused without login', bk.status === 401 && !bk.text.includes('INSERT INTO'), bk.status);

    console.log('\nS3. Login');
    const bad = await login(USER, 'wrong');
    check('S3 wrong password -> 401 "Invalid credentials."', bad.status === 401 && bad.json?.message === 'Invalid credentials.', bad.json);
    const ok = await login(USER, PASSWORD);
    const token = ok.json?.user?.token;
    check('S3 right password -> 200 with username and a 64-character session token', ok.status === 200 && ok.json.user.username === USER && /^[a-f0-9]{64}$/.test(token || ''), ok.json && { ...ok.json, user: { ...ok.json.user, token: token ? token.length + ' chars' : token } });

    console.log('\nS4. With a session, every read answers exactly as before the change');
    const beforeGets = JSON.parse(fs.readFileSync(beforeFile, 'utf8'));
    // MySQL never rolls back AUTO_INCREMENT counters (ids used by rolled-back rows stay used): ignore only those numbers
    const stripAdmins = (s) => s.replace(/INSERT INTO\s+`admin_users`[\s\S]*?;\n/, '').replace(/ AUTO_INCREMENT = \d+/g, '');
    const diffs = [];
    for (const [u, v] of Object.entries(beforeGets)) {
      const r = await fetch(BASE + u, { headers: { Authorization: `Bearer ${token}` } });
      let body = await r.text();
      let old = v.body;
      if (u === '/system/backup') { body = stripAdmins(body.replace(/^-- Created: .*$/m, '-- Created: <time>')); old = stripAdmins(old); }
      if (r.status !== v.status || body !== old) { diffs.push(`${u}: ${r.status} vs ${v.status}, ${body.length} vs ${old.length} chars`); fs.writeFileSync(`${out}/s4_new_${u.replace(/\W+/g,'_')}.txt`, body); fs.writeFileSync(`${out}/s4_old_${u.replace(/\W+/g,'_')}.txt`, old); }
    }
    check(`S4 all ${Object.keys(beforeGets).length} read requests identical to the old server (backup: ignoring AUTO_INCREMENT counters only)`, diffs.length === 0, diffs);
    const apply = await call('POST', '/leaves/apply', { token, body: { employee_id: '062', leave_type: 'Vacation Leave', num_days: 1, inclusive_dates: 'SECURITY TEST', reason: 'test', date_from: null, date_to: null } });
    check('S4 a write with a session works as before (file a leave -> 200)', apply.status === 200, apply.json);

    console.log('\nS5. Logout and session end');
    const t2 = (await login(USER, PASSWORD)).json.user.token;
    check('S5 second session works', (await call('GET', '/stats', { token: t2 })).status === 200);
    const lo = await call('POST', '/logout', { token: t2 });
    check('S5 logout -> 200', lo.status === 200, lo.json);
    check('S5 token after logout -> 401', (await call('GET', '/stats', { token: t2 })).status === 401);
    check('S5 other session still works', (await call('GET', '/stats', { token })).status === 200);
    const realNow = Date.now;
    Date.now = () => realNow() + 8 * 60 * 60 * 1000 + 60000;
    const idle = await call('GET', '/stats', { token });
    Date.now = realNow;
    check('S5 session idle for more than 8 hours -> 401 "Your session has ended. Please log in again."', idle.status === 401 && /session has ended/.test(idle.json?.error), idle.json);
    check('S5 that session stays ended', (await call('GET', '/stats', { token })).status === 401);

    console.log('\nS6. Wrong-password limit');
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await login(LOCKUSER, 'wrong' + i)).status);
    const locked = await login(LOCKUSER, PASSWORD);
    check('S6 5 wrong passwords -> 401 each', codes.every(c => c === 401), codes);
    check('S6 6th try, even with the right password -> 429 "Too many failed attempts..."', locked.status === 429 && /Too many failed attempts\. Try again in 5 minutes\./.test(locked.json?.message), locked.json);
    check('S6 other usernames are not locked', (await login(USER, PASSWORD)).status === 200);
    Date.now = () => realNow() + 5 * 60 * 1000 + 1000;
    const unlocked = await login(LOCKUSER, PASSWORD);
    Date.now = realNow;
    check('S6 after 5 minutes the right password works again', unlocked.status === 200);

    console.log('\nS7. Only the app itself may call the API from a web page (CORS)');
    const acao = async (origin, method = 'GET') => (await fetch(BASE + '/ping', { method, headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } })).headers.get('access-control-allow-origin');
    check('S7 http://localhost:5173 (the app in development) allowed', (await acao('http://localhost:5173')) === 'http://localhost:5173');
    check('S7 installed app page (Origin null) allowed', (await acao('null')) === 'null');
    check('S7 other website (https://evil.example) not allowed', (await acao('https://evil.example')) === null);
    check('S7 other website preflight (OPTIONS) not allowed', (await acao('https://evil.example', 'OPTIONS')) === null);
    check('S7 http://localhost:3000 (another local page) not allowed', (await acao('http://localhost:3000')) === null);

    console.log('\nS8. Forgot Password needs the recovery code');
    const code = process.env.ADMIN_RECOVERY_CODE;
    check('S8 recovery code is configured on this device', auth.recoveryCodeConfigured());
    const t3 = (await login(USER, PASSWORD)).json.user.token;
    const noCode = await call('PUT', '/auth/reset-password', { body: { username: USER, newPassword: 'New-Pass-456' } });
    check('S8 username only (the old way) -> 401 "The recovery code is incorrect."', noCode.status === 401 && noCode.json?.error === 'The recovery code is incorrect.', noCode.json);
    const wrongCode = await call('PUT', '/auth/reset-password', { body: { username: USER, newPassword: 'New-Pass-456', recoveryCode: 'AAAA-BBBB-CCCC-DDDD' } });
    check('S8 wrong code -> 401', wrongCode.status === 401);
    check('S8 password unchanged after refused resets', (await login(USER, PASSWORD)).status === 200);
    const lower = code.toLowerCase().replace(/-/g, ' ');
    const good = await call('PUT', '/auth/reset-password', { body: { username: USER, newPassword: 'New-Pass-456', recoveryCode: lower } });
    check('S8 right code (case and dashes ignored) -> 200 "Password updated successfully."', good.status === 200 && good.json?.success === true, good.json);
    check('S8 old password no longer works', (await login(USER, PASSWORD)).status === 401);
    check('S8 new password works', (await login(USER, 'New-Pass-456')).status === 200);
    check('S8 sessions from before the reset were ended', (await call('GET', '/stats', { token: t3 })).status === 401);
    const nobody = await call('PUT', '/auth/reset-password', { body: { username: 'no_such_user', newPassword: 'x', recoveryCode: code } });
    check('S8 right code, unknown username -> 404 (as before)', nobody.status === 404, nobody.json);
    const rc = [];
    for (let i = 0; i < 5; i++) rc.push((await call('PUT', '/auth/reset-password', { body: { username: USER, newPassword: 'x', recoveryCode: 'WRONG-' + i } })).status);
    const rlock = await call('PUT', '/auth/reset-password', { body: { username: USER, newPassword: 'Other-789', recoveryCode: code } });
    check('S8 5 wrong codes, then even the right code -> 429', rc.every(c => c === 401) && rlock.status === 429, { rc, last: rlock.json });
    Date.now = () => realNow() + 5 * 60 * 1000 + 1000; auth.clearFailures('reset'); Date.now = realNow;
    delete process.env.ADMIN_RECOVERY_CODE;
    const off = await call('PUT', '/auth/reset-password', { body: { username: USER, newPassword: 'x', recoveryCode: code } });
    process.env.ADMIN_RECOVERY_CODE = code;
    check('S8 device without a recovery code -> 403 "Password reset is not set up on this device..."', off.status === 403 && /not set up on this device/.test(off.json?.error), off.json);
    // put the test user's password back for the screen test
    await conn.execute('UPDATE admin_users SET password = ? WHERE username = ?', [await bcrypt.hash(PASSWORD, 10), USER]);

    console.log('\nU. Screens (headless Chrome on the real app)');
    chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--remote-debugging-port=9350', `--user-data-dir=${out}/chrome-prof-sec`, '--window-size=1280,1000', 'about:blank']);
    let target;
    for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch('http://127.0.0.1:9350/json')).json()).find(t => t.type === 'page'); } catch { await sleep(250); } }
    const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const waits = {}; const errors = []; const statuses = []; const methods = {};
    ws.onmessage = (m) => { const d = JSON.parse(m.data);
      if (d.id && waits[d.id]) { waits[d.id](d); delete waits[d.id]; return; }
      if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
      if (d.method === 'Network.requestWillBeSent') methods[d.params.requestId] = d.params.request.method;
      if (d.method === 'Network.responseReceived' && d.params.response.url.includes(':5000/api') && methods[d.params.requestId] !== 'OPTIONS') statuses.push(`${d.params.response.status} ${d.params.response.url.replace(/^.*\/api/, '')}`);
    };
    const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waits[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
    const typeInto = (sel, val) => ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, ${JSON.stringify(val)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const hash = () => ev('location.hash');
    await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Network.enable');

    await cmd('Page.navigate', { url: 'http://localhost:5173/' }); await sleep(2500);
    await ev(`localStorage.setItem('admin_user', JSON.stringify({ username: 'admin' })); true`); // old-style login, no token
    await cmd('Page.reload'); await sleep(3500);
    check('U1 old-style stored login (no token) is sent back to the login screen', (await hash()) === '#/login' && !(await ev(`localStorage.getItem('admin_user')`)), await hash());

    await typeInto('input[type=text]', USER); await typeInto('input[type=password]', 'wrong');
    await ev(`document.querySelector('form button[type=submit]').click(); true`); await sleep(1200);
    check('U2 wrong password shows "Invalid credentials." and stays on login', (await ev(`document.body.textContent.includes('Invalid credentials.')`)) && (await hash()) === '#/login');
    await typeInto('input[type=password]', PASSWORD);
    await ev(`document.querySelector('form button[type=submit]').click(); true`); await sleep(3500);
    const stored = await ev(`JSON.parse(localStorage.getItem('admin_user') || 'null')`);
    check('U3 right password opens the Dashboard and stores the session token', (await hash()) === '#/' && stored?.username === USER && /^[a-f0-9]{64}$/.test(stored?.token || ''), await hash());
    await shot('sec_u3_dashboard');
    statuses.length = 0;
    for (const h of ['/employees', '/leaves', '/history', '/ledger-summary', '/settings', '/']) { await cmd('Page.navigate', { url: `http://localhost:5173/#${h}` }); await sleep(2500); }
    await cmd('Page.navigate', { url: 'http://localhost:5173/#/employees' }); await sleep(2500);
    await ev(`document.querySelectorAll('.emp-row')[0]?.click(); true`); await sleep(1200);
    await ev(`document.querySelector('[title="View Leave Card Report"]')?.click(); true`); await sleep(2500);
    const nonOk = statuses.filter(s => !s.startsWith('200') && !s.startsWith('304'));
    check(`U4 all pages load their data with the session (${statuses.length} API calls, all 200)`, statuses.length > 10 && nonOk.length === 0, nonOk);
    check('U4 still logged in after visiting every page and a leave card', /^#\/employees\/.+\/leave-card$/.test(await hash()), await hash());

    await cmd('Page.navigate', { url: 'http://localhost:5173/#/settings' }); await sleep(2500);
    const bkStatus = await ev(`fetch('http://localhost:5000/api/system/backup', { headers: { Authorization: 'Bearer ' + JSON.parse(localStorage.getItem('admin_user')).token } }).then(r => r.status)`);
    check('U5 database backup works with the session (same request as the Backup button)', bkStatus === 200, bkStatus);

    auth.endAllSessions();           // what an app restart does
    await cmd('Page.navigate', { url: 'http://localhost:5173/#/employees' }); await sleep(1000);
    await ev(`window.dispatchEvent(new Event('focus')); true`);
    await cmd('Page.navigate', { url: 'http://localhost:5173/#/' }); await sleep(3500);
    check('U6 session ended on the server -> app returns to the login screen by itself', (await hash()) === '#/login' && !(await ev(`localStorage.getItem('admin_user')`)), await hash());

    await typeInto('input[type=text]', USER); await typeInto('input[type=password]', PASSWORD);
    await ev(`document.querySelector('form button[type=submit]').click(); true`); await sleep(3000);
    const tok = (await ev(`JSON.parse(localStorage.getItem('admin_user')).token`));
    await ev(`[...document.querySelectorAll('button')].find(b => /logout/i.test(b.innerText))?.click(); true`); await sleep(1500);
    await ev(`[...document.querySelectorAll('.modal-overlay button')].find(b => b.innerText.trim() === 'Confirm Action')?.click(); true`); await sleep(1500);
    check('U7 Logout returns to the login screen', (await hash()) === '#/login', await hash());
    check('U7 Logout also ended the session on the server', (await call('GET', '/stats', { token: tok })).status === 401);

    await ev(`[...document.querySelectorAll('button')].find(b => b.innerText.includes('Forgot Password'))?.click(); true`); await sleep(800);
    check('U8 Forgot Password form has a Recovery Code field', await ev(`[...document.querySelectorAll('label')].some(l => l.innerText.trim().toLowerCase() === 'recovery code')`));
    const fill = async (u, c, p) => { await ev(`(() => { const ins = [...document.querySelectorAll('form input')]; const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; [${JSON.stringify(u)}, ${JSON.stringify(c)}, ${JSON.stringify(p)}, ${JSON.stringify(p)}].forEach((v, k) => { s.call(ins[k], v); ins[k].dispatchEvent(new Event('input', { bubbles: true })); }); return ins.length; })()`); await ev(`document.querySelector('form button[type=submit]').click(); true`); await sleep(1500); };
    await fill(USER, 'AAAA-BBBB-CCCC-DDDD', 'Screen-Pass-1');
    check('U8 wrong recovery code shows "The recovery code is incorrect."', await ev(`document.body.textContent.includes('The recovery code is incorrect.')`));
    await shot('sec_u8_forgot_wrong_code');
    await fill(USER, code, 'Screen-Pass-1');
    check('U8 right recovery code shows "Password updated successfully!"', await ev(`document.body.textContent.includes('Password updated successfully')`));
    check('U8 the new password works', (await login(USER, 'Screen-Pass-1')).status === 200);
    check('U9 no browser errors during the screen test', errors.filter(e => !/401|Unauthorized/.test(e)).length === 0, errors);
    ws.close();
  } catch (e) { fail++; console.error('TEST ERROR', e); }
  finally {
    if (chrome) chrome.kill();
    await conn.rollback(); conn.release();
    db.execute = real.execute; db.query = real.query; db.getConnection = real.getConnection;
    const after = await fingerprint(db);
    check('ROLLBACK: database identical to before the test (including admin users and passwords)', before === after, { before: before.slice(0, 200), after: after.slice(0, 200) });
    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})();
