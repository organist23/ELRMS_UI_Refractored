// Browser E2E: opening the app with an expired login shows the login screen, never the dashboard first.
// Harness of leave-day-guard: real screens, real server, real database, always rolled back.
// usage: node login_flash_test.js <scratch dir>   (needs the Vite dev server on :5173)
const path = require('path');
const { run, browser, check, sleep, serverDir } = require('../../leave-day-guard/tests/harness');
const bcrypt = require(path.join(serverDir, 'node_modules/bcrypt'));
const scratch = path.resolve(process.argv[2]);

run(async ({ q, token }) => {
  // a test account that exists only inside this transaction
  await q('INSERT INTO admin_users SET ?', [{ username: 'flash-test', password: await bcrypt.hash('right-password', 4) }]);
  const b = await browser(token, scratch);
  try {
    // Notes which page is on the screen in every frame. __down: the server cannot be reached for that many ms.
    await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const start = Date.now(); let last = '';
      const down = Number(sessionStorage.getItem('__down') || 0);
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (m, u, ...a) { return open.call(this, m, Date.now() - start < down ? 'http://localhost:1/' : u, ...a); };
      const look = () => {
        const page = document.querySelector('.login-screen') ? 'login' : document.querySelector('.sidebar') ? 'app' : 'blank';
        if (page !== last && !window.__leaving) { last = page; sessionStorage.setItem('__seen', JSON.stringify([...JSON.parse(sessionStorage.getItem('__seen') || '[]'), page])); }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    })()` });
    const open = async (user, { hash = '', down = 0, wait = 2500 } = {}) => {
      // __leaving: the page being left is not noted any more, only what comes after the reload
      await b.js(`window.__leaving = true; localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem('__down', '${down}'); ${user ? `localStorage.setItem('admin_user', ${JSON.stringify(JSON.stringify(user))});` : ''} location.hash = '${hash}'; true`);
      await b.cmd('Page.reload'); await sleep(wait);
      return (await b.js(`sessionStorage.getItem('__seen')`) || '[]');
    };
    const seen = JSON.parse;
    const saved = () => b.js(`localStorage.getItem('admin_user')`);
    const same = (a, x) => JSON.stringify(a) === JSON.stringify(x);
    const expired = { username: 'admin', token: '0'.repeat(64) };

    let s = seen(await open(null));
    check('no saved login: login screen', same(s, ['blank', 'login']), s);
    s = seen(await open(expired));
    check('expired login: login screen, the dashboard is never shown', same(s, ['blank', 'login']), s);
    check('expired login: it is removed', await saved() === null);
    s = seen(await open(expired, { hash: '#/employees' }));
    check('expired login on another page: login screen only', same(s, ['blank', 'login']), s);
    s = seen(await open({ username: 'admin' }));
    check('saved login without a token (older version): login screen only', same(s, ['blank', 'login']), s);
    s = seen(await open({ username: 'admin', token }));
    check('valid login: the app, no login screen', same(s, ['blank', 'app']), s);
    s = seen(await open({ username: 'admin', token }, { hash: '#/leaves' }));
    check('valid login, page reloaded: stays on the same page', same(s, ['blank', 'app']) && await b.js('location.hash') === '#/leaves', s);
    s = seen(await open({ username: 'admin', token }, { down: 1500, wait: 4500 }));
    check('server starts 1.5 seconds later, valid login: waits, then the app', same(s, ['blank', 'app']), s);
    s = seen(await open(expired, { down: 1500, wait: 4500 }));
    check('server starts 1.5 seconds later, expired login: waits, then login', same(s, ['blank', 'login']), s);
    s = seen(await open(expired, { down: 60000, wait: 9000 }));
    check('server never answers: login screen after a few seconds', same(s, ['blank', 'login']), s);

    // logging in and out as before
    await open(null);
    const field = (n, v) => b.js(`(() => { const e = document.querySelectorAll('.login-screen input')[${n}]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${v}'); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const submit = () => b.js(`document.querySelector('.login-screen form').requestSubmit(); true`);
    await field(0, 'flash-test'); await field(1, 'wrong'); await submit();
    check('wrong password: message, still on the login screen', await b.until(`/Invalid credentials/.test(document.querySelector('.login-screen')?.textContent || '')`));
    await field(1, 'right-password'); await submit();
    check('right password: the app opens', await b.until(`!!document.querySelector('.sidebar')`));
    await b.cmd('Page.reload'); await sleep(2500);
    check('reload: still logged in', await b.js(`!!document.querySelector('.sidebar')`));
    // a session that ends while the app is open is still handled by utils/api.js
    await b.js(`localStorage.setItem('admin_user', ${JSON.stringify(JSON.stringify(expired))}); location.hash = '#/employees'; true`);
    check('session ends while working: back to login', await b.until(`!!document.querySelector('.login-screen')`));
  } finally { b.close(); }
});
