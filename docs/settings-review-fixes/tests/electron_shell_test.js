// Desktop-shell test for docs/settings-review-fixes: runs the REAL main.js + preload.js in Electron.
// shell.openExternal and dialog.showMessageBox are recorded instead of opening anything, and downloads are
// saved to a temporary folder (or cancelled) instead of showing the Save dialog.
// usage: npx electron docs/settings-review-fixes/tests/electron_shell_test.js <repo folder>
// Needs the app's Vite server on :5173 (the window loads the login page; no login, no database use).
const electron = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const opened = []; const dialogs = []; let failOpen = false;
electron.shell.openExternal = async (url) => { opened.push(url); if (failOpen) throw new Error('no handler'); };
electron.dialog.showMessageBox = async (win, opts) => { dialogs.push(opts); return { response: 0 }; };
const repo = process.argv[process.argv.length - 1];
require(path.join(repo, 'main.js'));

const { app, BrowserWindow, session } = electron;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)}`); };
const GMAIL = 'https://mail.google.com/mail/?view=cm&fs=1&to=guimbakeiphil23%40gmail.com&su=ELRMS%20inquiry';

app.whenReady().then(async () => {
  let win; for (let i = 0; i < 50 && !win; i++) { await sleep(200); win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('http')); }
  await sleep(2500);
  const page = win.webContents.getURL();
  const run = (code) => win.webContents.executeJavaScript(code);
  const click = async (href, blank) => {
    opened.length = 0;
    await run(`(() => { const a = document.createElement('a'); a.href = ${JSON.stringify(href)}; ${blank ? "a.target = '_blank';" : ''} document.body.appendChild(a); a.click(); a.remove(); true; })()`);
    await sleep(1200);
    const extra = BrowserWindow.getAllWindows().filter(w => w !== win); extra.forEach(w => w.destroy());
    return { opened: [...opened], extra: extra.length, same: win.webContents.getURL() === page };
  };

  // email links
  let r = await click(GMAIL, true);
  check('Gmail compose link (new window) goes to the browser; no window inside the app', r.opened[0] === GMAIL && r.extra === 0 && r.same, r);
  r = await click(GMAIL, false);
  check('Gmail compose link (same window) goes to the browser; app page stays', r.opened[0] === GMAIL && r.same, r);
  r = await click('mailto:guimbakeiphil23@gmail.com?subject=ELRMS%20inquiry', false);
  check('mailto link goes to the email app', r.opened[0] === 'mailto:guimbakeiphil23@gmail.com?subject=ELRMS%20inquiry' && r.same, r);

  // #3: no new in-app windows at all
  r = await click('https://example.com/', true);
  check('#3 other web link (new window) opens in the browser, NOT inside the app', r.opened[0] === 'https://example.com/' && r.extra === 0, r);
  opened.length = 0;
  await run(`window.open('https://example.org/x'); true`); await sleep(1000);
  let extra = BrowserWindow.getAllWindows().filter(w => w !== win);
  check('#3 window.open(https) opens in the browser, no in-app window', opened[0] === 'https://example.org/x' && extra.length === 0, { opened, extra: extra.length });
  extra.forEach(w => w.destroy()); opened.length = 0;
  await run(`window.open('about:blank'); window.open('file:///C:/Windows/win.ini'); true`); await sleep(1000);
  extra = BrowserWindow.getAllWindows().filter(w => w !== win);
  check('#3 non-web window.open (about:, file:) is refused and not handed out', opened.length === 0 && extra.length === 0, { opened, extra: extra.length });
  extra.forEach(w => w.destroy());

  // #4: failure is shown to the user
  failOpen = true; dialogs.length = 0;
  r = await click(GMAIL, true); await sleep(500);
  check('#4 email cannot be opened -> a message points to the Copy button', dialogs.length === 1 && /email could not be opened/.test(dialogs[0].message) && /Copy button/.test(dialogs[0].detail), dialogs);
  failOpen = false;

  // #1/#2: download result reaches the page (preload onDownloadDone)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elrms-dl-'));
  let mode = 'save';
  session.defaultSession.on('will-download', (e, item) => { if (mode === 'save') item.setSavePath(path.join(dir, item.getFilename())); else item.cancel(); });
  const download = async (name) => run(`new Promise(res => {
      const stop = window.electronAPI.onDownloadDone((d) => { stop(); res(d); });
      const url = URL.createObjectURL(new Blob(['-- test file, not a real backup\\n'], { type: 'application/sql' }));
      const a = document.createElement('a'); a.href = url; a.download = ${JSON.stringify(name)}; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => res({ state: 'timeout' }), 8000);
    })`);
  check('preload exposes onDownloadDone', await run(`typeof window.electronAPI?.onDownloadDone === 'function'`));
  let d = await download('test_backup.sql');
  check('#1 saved download -> page gets "completed" with the file name; file exists', d.state === 'completed' && d.filename === 'test_backup.sql' && fs.existsSync(path.join(dir, 'test_backup.sql')), d);
  mode = 'cancel';
  d = await download('cancelled.sql');
  check('#1 cancelled save -> page gets "cancelled"; no file', d.state === 'cancelled' && !fs.existsSync(path.join(dir, 'cancelled.sql')), d);
  fs.rmSync(dir, { recursive: true, force: true });

  console.log(`\n${pass} passed, ${fail} failed`);
  app.exit(fail ? 1 : 0);
});
