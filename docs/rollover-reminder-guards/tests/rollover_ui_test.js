// UI end-to-end test against the LIVE app (Vite :5173 + server :5000) in headless Chrome.
// Read-only: no button that saves anything is pressed. The "rollover pending" state is simulated by
// rewriting the /api/system/audit response inside this browser only (Fetch domain).
const { spawn } = require('child_process');
const fs = require('fs');
const out = process.argv[2];
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-gpu', '--remote-debugging-port=9340', `--user-data-dir=${out}/chrome-prof-ui`,
  '--window-size=1280,1100', 'about:blank']);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { if (ok) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, info !== undefined ? JSON.stringify(info) : ''); } };

(async () => {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:9340/json')).json()).find(t => t.type === 'page'); } catch { await sleep(250); }
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const waits = {};
  const errors = []; let auditOverride = null; let auditCalls = 0; const writes = [];
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waits[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waits[d.id]) { waits[d.id](d); delete waits[d.id]; return; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
    if (d.method === 'Network.requestWillBeSent') {
      const { method, url } = d.params.request;
      if (url.includes(':5000/') && method !== 'GET' && method !== 'OPTIONS') writes.push(`${method} ${url}`);
    }
    if (d.method === 'Fetch.requestPaused') {
      const p = d.params;
      if (p.responseStatusCode === undefined) { cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
      auditCalls++;
      const body = await cmd('Fetch.getResponseBody', { requestId: p.requestId });
      let json = JSON.parse(body.result.base64Encoded ? Buffer.from(body.result.body, 'base64').toString() : body.result.body);
      if (auditOverride) json = { ...json, ...auditOverride };
      cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify(json)).toString('base64') });
    }
  };
  const evalJs = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
  const go = async (hash, wait = 3500) => { await cmd('Page.navigate', { url: `http://localhost:5173/#${hash}` }); await sleep(wait); };
  const text = (sel) => evalJs(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`);

  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Network.enable');
  await cmd('Fetch.enable', { patterns: [{ urlPattern: '*system/audit*', requestStage: 'Response' }] });
  await cmd('Page.navigate', { url: 'http://localhost:5173/login' }); await sleep(1500);
  await evalJs(`localStorage.setItem('admin_user', JSON.stringify({ username: 'preview' })); true`);

  try {
    console.log('U1. Dashboard today (real server data)');
    await go('/', 4500);
    const real = await evalJs(`fetch('http://localhost:5000/api/system/audit').then(r => r.json())`);
    const rr = await text('.rr-card');
    check('U1 reminder shown in December', real.month === 12 ? !!rr : !rr, { month: real.month, rr });
    const days = Math.round((new Date(real.year + 1, 0, 1) - new Date(new Date().setHours(0, 0, 0, 0))) / 86400000);
    check(`U1 shows ${real.year} -> ${real.year + 1} and "in ${days} days"`, rr && rr.includes(`${real.year} → ${real.year + 1}`) && rr.includes(`in ${days} days`), rr);
    check('U1 checklist reflects December credits', rr && rr.includes(real.pendingAccrual ? 'December credits not generated yet' : 'December credits generated'), rr);
    const pendingTile = await evalJs(`[...document.querySelectorAll('.stat-card')].find(c => c.textContent.includes('Pending Approval'))?.querySelector('h3')?.innerText`);
    check('U1 checklist matches Pending Approval tile', rr && (pendingTile === '0' ? rr.includes('No pending approvals') : rr.includes(`${pendingTile} pending approval`)), { pendingTile });
    check('U1 Annual Maintenance banner not shown', !(await evalJs(`document.body.textContent.includes('Annual System Maintenance')`)));
    await evalJs(`document.querySelector('.rr-card').scrollIntoView({block:'center'}); true`); await shot('ui_u1_dashboard_december');

    console.log('U2. Audit re-checked when the window regains focus');
    const c0 = auditCalls;
    await evalJs(`window.dispatchEvent(new Event('focus')); true`); await sleep(1200);
    check('U2 focus -> audit fetched again', auditCalls === c0 + 1, { before: c0, after: auditCalls });

    console.log('U3. Simulated January: rollover pending');
    auditOverride = { month: 1, year: real.year + 1, prevYear: real.year, pendingRollover: true, pendingAccrual: true };
    await evalJs(`window.dispatchEvent(new Event('focus')); true`); await sleep(1500);
    check('U3 Dashboard switches to Annual Maintenance banner (no reload)', await evalJs(`document.body.textContent.includes('Annual System Maintenance')`));
    check('U3 December reminder hidden', !(await text('.rr-card')));
    await evalJs(`window.scrollTo(0,0); true`); await shot('ui_u3_dashboard_pending');

    await go('/employees', 4000);
    await evalJs(`document.querySelectorAll('.emp-row')[0].click(); true`); await sleep(1200);
    const btn = (label) => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`;
    const st = await evalJs(`JSON.stringify({ enc: ${btn('Rollover Required...')}?.title, tardy: ${btn('Deduct For Tardy')}?.title, mon: ${btn('Monetize VL / SL')}?.title, tOp: getComputedStyle(${btn('Deduct For Tardy')}).opacity, mOp: getComputedStyle(${btn('Monetize VL / SL')}).opacity, gen: ${btn('Rollover Required First')}?.disabled, encOp: getComputedStyle(${btn('Rollover Required...')}).opacity })`);
    const s3 = JSON.parse(st);
    check('U3 Encode shows "Rollover Required..."', s3.enc === 'Rollover Required', s3);
    check('U3 Tardy and Monetize greyed with "Rollover Required" tooltip', s3.tardy === 'Rollover Required' && s3.mon === 'Rollover Required' && s3.tOp === '0.6' && s3.mOp === '0.6', s3);
    check('U3 Confirm Generate disabled "Rollover Required First"', s3.gen === true, s3);
    for (const label of ['Rollover Required...', 'Deduct For Tardy', 'Monetize VL / SL']) {
      await evalJs(`${btn(label)}.click(); true`); await sleep(600);
      check(`U3 clicking "${label}" opens no window`, !(await evalJs(`!!document.querySelector('.modal-overlay')`)));
    }
    await evalJs(`document.querySelector('.premium-card [title="Rollover Required"]')?.scrollIntoView({block:'center'}); true`); await shot('ui_u3_employees_pending');

    console.log('U4. Back to real state: buttons work normally');
    auditOverride = null;
    await cmd('Page.reload'); await sleep(4000);
    await evalJs(`document.querySelectorAll('.emp-row')[0].click(); true`); await sleep(1200);
    for (const [label, title] of [['Encode Leave Application', 'Encode Leave'], ['Deduct For Tardy', 'Deduct Equivalent Day from VL'], ['Monetize VL / SL', 'Monetize VL / SL credits']]) {
      const t = await evalJs(`${btn(label)}?.title`);
      await evalJs(`${btn(label)}.click(); true`); await sleep(700);
      const open = await evalJs(`!!document.querySelector('.modal-overlay')`);
      check(`U4 "${label}" enabled and opens its window`, t === title && open, { t, open });
      await evalJs(`(document.querySelector('.modal-overlay [class*="icon-btn"]') || [...document.querySelectorAll('.modal-overlay button')].find(b => /cancel/i.test(b.innerText)))?.click(); true`); await sleep(500);
      if (await evalJs(`!!document.querySelector('.modal-overlay')`)) { await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); true`); await sleep(400); }
      check(`U4 "${label}" window closed without saving`, !(await evalJs(`!!document.querySelector('.modal-overlay')`)));
    }

    console.log('U5. Rollover window (Settings) refuses a year that has not ended');
    await go('/settings', 3000);
    await evalJs(`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Yearly Rollover').click(); true`); await sleep(800);
    const setYear = async (y) => { await evalJs(`(() => { const i = document.querySelector('.modal-overlay input[type=number]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '${y}'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(400); };
    const startBtn = `[...document.querySelectorAll('.modal-overlay button')].find(b => b.innerText.includes('Start Rollover'))`;
    const def = await evalJs(`JSON.stringify({ v: document.querySelector('.modal-overlay input[type=number]').value, max: document.querySelector('.modal-overlay input[type=number]').max, dis: ${startBtn}.disabled })`);
    check(`U5 default source year ${real.year - 1}, max ${real.year - 1}, Start enabled`, def === JSON.stringify({ v: String(real.year - 1), max: String(real.year - 1), dis: false }), def);
    await setYear(real.year);
    const cur = await evalJs(`JSON.stringify({ dis: ${startBtn}.disabled, msg: document.querySelector('.modal-overlay').innerText.includes('${real.year} has not ended yet') })`);
    check(`U5 ${real.year}: warning shown and Start disabled`, cur === JSON.stringify({ dis: true, msg: true }), cur);
    await shot('ui_u5_rollover_modal');
    await setYear(real.year - 1);
    check(`U5 back to ${real.year - 1}: Start enabled again (not pressed)`, !(await evalJs(`${startBtn}.disabled`)));
    await evalJs(`[...document.querySelectorAll('.modal-overlay button')].find(b => b.innerText.trim() === 'Cancel').click(); true`); await sleep(400);

    console.log('U6. Other pages still load without errors');
    for (const h of ['/leaves', '/history', '/ledger-summary', '/']) { await go(h, 3000); }
    check('U6 no save/update requests were sent during the whole test', writes.length === 0, writes);
    check('U6 no browser errors on any page', errors.length === 0, errors);
  } catch (e) { fail++; console.error('TEST ERROR', e); }
  finally {
    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    ws.close(); chrome.kill(); process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
