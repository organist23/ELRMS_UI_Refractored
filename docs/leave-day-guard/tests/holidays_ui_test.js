// Browser E2E: Settings > Holidays. usage: node holidays_ui_test.js <scratch dir>   (needs the Vite dev server on :5173)
const path = require('path');
const { run, browser, check, sleep } = require('./harness');
const scratch = path.resolve(process.argv[2]);

run(async ({ q, token }) => {
  await q('DELETE FROM holidays'); // rolled back
  const b = await browser(token, scratch);
  const row = (date) => b.text(`li[data-date="${date}"]`);
  const inRow = (date, label) => b.click(`li[data-date="${date}"] button`, label);
  try {
    await b.go('#/settings');
    await b.click('.settings-tab-btn', 'Holidays');
    check('tab opens with 14 automatic holidays of 2026', await b.until(`document.querySelectorAll('li[data-date]').length === 14`) && /Christmas Day/.test(await row('2026-12-25')), await b.text('.settings-content'));
    await b.shot(path.join(scratch, 'holidays_list.png'));

    await inRow('2026-12-25', 'Check leaves');
    check('Check leaves on Dec 25 lists the Force Leave of DEC 23-25: 3 days, should be 2', await b.until(`/DEC 23-25/.test(document.querySelector('.hol-affected')?.textContent || '')`) && /Saved as 3 days, should be 2 days/.test(await b.text('.hol-affected')), await b.text('.hol-affected'));

    await b.setVal('#hol-date', '2026-12-24'); await b.setVal('#hol-name', 'Christmas Eve'); await sleep(200);
    await b.click('.hol-form button', 'Add');
    check('added holiday appears in the list', await b.until(`!!document.querySelector('li[data-date="2026-12-24"]')`) && /Christmas Eve Added/.test((await row('2026-12-24')).replace('EveAdded', 'Eve Added')), await row('2026-12-24'));
    check('adding shows the leaves to check, now 1 day', await b.until(`/Christmas Eve/.test(document.querySelector('.hol-affected')?.textContent || '')`) && /Saved as 3 days, should be 1 day/.test(await b.text('.hol-affected')), await b.text('.hol-affected'));
    check('form is emptied after saving', await b.js(`document.querySelector('#hol-name').value === '' && document.querySelector('#hol-date').value === ''`));

    await b.setVal('#hol-date', '2026-12-25'); await b.setVal('#hol-name', 'Xmas'); await sleep(200);
    await b.click('.hol-form button', 'Add');
    check('duplicate date: message shown, typed values kept', await b.until(`/already an automatic holiday/.test(document.body.textContent)`) && await b.js(`document.querySelector('#hol-name').value === 'Xmas'`));

    await inRow('2026-12-08', 'Turn off');
    check('turn off: marked for 2026', await b.until(`/turned off for 2026/.test(document.querySelector('li[data-date="2026-12-08"]')?.textContent || '')`));
    await b.click('.hol-year button', ''); await sleep(1200); // previous year
    check('previous year: its own dates, Dec 8 still on', /2025/.test(await b.text('.hol-year')) && !!(await row('2025-04-18')) && !/turned off/.test(await row('2025-12-08')));
    await b.js(`document.querySelector('[aria-label="Next year"]').click(); true`); await sleep(1200);
    await inRow('2026-12-08', 'Turn on');
    check('turn on again', await b.until(`!/turned off/.test(document.querySelector('li[data-date="2026-12-08"]')?.textContent || 'turned off')`));

    await inRow('2026-12-24', 'Remove'); await sleep(500);
    check('remove asks first', /Remove Christmas Eve/.test(await b.text('body')) && !!(await row('2026-12-24')));
    await b.js(`(() => { const x = [...document.querySelectorAll('button')].filter(e => /^(confirm|yes|proceed|ok)/i.test(e.textContent.trim())); if (!x.length) throw new Error('no confirm button'); x[x.length - 1].click(); return true; })()`);
    check('removed after confirming', await b.until(`!document.querySelector('li[data-date="2026-12-24"]')`));

    await b.cmd('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(400);
    check('no sideways scroll at 1000px', await b.js(`(() => { const c = document.querySelector('.settings-content'); return c.scrollWidth <= c.clientWidth + 1; })()`));
    check('only /holidays was written to', b.writes.length > 0 && b.writes.every(w => / \/holidays/.test(w)), b.writes);
    check('no browser errors', b.errors.length === 0, b.errors);
  } finally { b.close(); }
});
