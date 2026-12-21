// Shared by the leave-day-guard tests. The real server (server/index.js) runs in-process on :5001 against the
// REAL database, inside ONE transaction that is ALWAYS ROLLED BACK. The admin's own app keeps :5000.
// Table checksums before and after prove that nothing was left behind.
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn } = require('child_process');
const root = path.resolve(__dirname, '../../..');
const serverDir = path.join(root, 'server');
process.chdir(serverDir);
const db = require(path.join(serverDir, 'db'));
const auth = require(path.join(serverDir, 'helpers/auth'));
const { ensureTable } = require(path.join(serverDir, 'helpers/holidays'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, ok, info) => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)}`);
};

async function checksums(q) {
  const out = {};
  for (const r of (await q('SHOW TABLES'))[0]) {
    const t = Object.values(r)[0];
    out[t] = [(await q('CHECKSUM TABLE `' + t + '`'))[0][0].Checksum, (await q('SELECT COUNT(*) n FROM `' + t + '`'))[0][0].n];
  }
  return JSON.stringify(out);
}

async function run(body) {
  for (const host of ['127.0.0.1', '::1']) {
    const busy = await new Promise(r => { const s = net.connect({ port: 5001, host }); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
    if (busy) { console.log('ABORT: something already listens on :5001'); process.exit(2); }
  }
  process.env.PORT = '5001';
  await ensureTable(); // creating a table would end a transaction, so it must exist first
  const real = { execute: db.execute, query: db.query, getConnection: db.getConnection };
  const before = await checksums((s) => db.query(s));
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
  const token = auth.createSession('admin');
  const call = async (method, url, data, tok = token) => {
    const r = await fetch('http://127.0.0.1:5001/api' + url, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: data ? JSON.stringify(data) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  const q = async (sql, p) => (await conn.query(sql, p))[0];
  try { await body({ call, q, token }); }
  catch (e) { fail++; console.error('TEST ERROR', e.stack); }
  finally {
    await conn.rollback(); conn.release(); Object.assign(db, real);
    const after = await checksums((s) => db.query(s));
    check('ROLLBACK: every table has the same checksum and row count as before the test', before === after, { before, after });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

// Real app screens (Vite on :5173) in headless Chrome; its API calls are redirected to the test server.
async function browser(token, scratch, port = 9361) {
  const prof = path.join(scratch, 'chrome-prof-guard');
  fs.rmSync(prof, { recursive: true, force: true });
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--window-size=1500,1000', 'about:blank']);
  let target;
  for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { await sleep(250); } }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => { ws.onopen = r; });
  let id = 0; const waits = {}; const errors = []; const writes = [];
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waits[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Fetch.requestPaused') {
      const rq = d.params.request;
      if (!['GET', 'OPTIONS'].includes(rq.method)) writes.push(`${rq.method} ${rq.url.split('/api')[1]}`);
      cmd('Fetch.continueRequest', { requestId: d.params.requestId, url: rq.url.replace('://localhost:5000/', '://127.0.0.1:5001/') });
    }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value || a.description).join(' '));
    if (waits[d.id]) { waits[d.id](d); delete waits[d.id]; }
  };
  const js = async (expression) => {
    const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result?.result?.value;
  };
  const until = async (expression, ms = 8000) => { for (let t = 0; t < ms; t += 150) { if (await js(expression)) return true; await sleep(150); } return false; };
  const setVal = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const P = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] || HTMLInputElement;
    Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  const click = (scope, text) => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)})].find(x => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (!b) throw new Error('no button: ' + ${JSON.stringify(text)}); b.click(); return true; })()`);
  const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)})?.textContent || '').replace(/\\s+/g, ' ').trim()`);
  const shot = async (file) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Fetch.enable', { patterns: [{ urlPattern: '*://localhost:5000/*', requestStage: 'Request' }] });
  await cmd('Page.navigate', { url: 'http://localhost:5173/' }); await sleep(1500);
  await js(`localStorage.setItem('admin_user', JSON.stringify({ username: 'admin', token: '${token}' })); true`);
  await cmd('Page.reload'); await sleep(3000);
  const go = async (hash) => { await js(`location.hash = '${hash}'; true`); await sleep(2000); };
  return { cmd, js, until, setVal, click, text, shot, go, errors, writes, close: () => chrome.kill() };
}

module.exports = { run, browser, check, sleep, root, serverDir };
