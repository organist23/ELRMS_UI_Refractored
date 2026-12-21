// Browser E2E for the code-review findings (docs/leave-day-guard/REVIEW-FIXES.md). Everything is rolled back.
// usage: node review_ui_test.js <scratch dir>   (needs the Vite dev server on :5173)
const path = require('path');
const { run, browser, check, sleep } = require('./harness');
const scratch = path.resolve(process.argv[2]);
const M = '.modal-content';
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

run(async ({ q, token }) => {
  await q('DELETE FROM holidays');
  const [emp] = await q(`SELECT e.id, e.full_name FROM employees e JOIN leave_balances b ON b.employee_id = e.id
    WHERE e.is_active = 1 AND b.vacation_leave >= 15 AND b.sick_leave >= 4 AND b.force_leave = 5 ORDER BY e.id LIMIT 1`);
  const E = emp.id;
  await q('DELETE FROM leave_applications WHERE employee_id = ?', [E]);
  const add = async (inclusive_dates, num_days, o = {}) => (await q('INSERT INTO leave_applications SET ?', [{ employee_id: E, leave_type: 'Vacation Leave', reason: 'ui', status: 'Pending Approval', inclusive_dates, num_days, ...o }])).insertId;
  const row = async (id) => (await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0];
  const bal = async () => (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [E]))[0];
  const xmas = await add('DEC 25', 1, { leave_type: 'Force Leave', status: 'Approved', with_pay: 1 });
  const half = await add('JAN 14', 0.5);
  const counted = await add('DEC 28-30', 3);
  await add('DEC 22', 1, { status: 'Approved', with_pay: 1, applied_at: new Date(2026, 10, 10) }); // closed month
  await add('14-16', 3, { status: 'Approved', with_pay: 3 });

  const b = await browser(token, scratch);
  const says = (re, sel = M) => b.until(`${re}.test((document.querySelector('${sel}')?.textContent || '').replace(/\\s+/g, ' '))`, 6000);
  const typed = (t) => b.setVal(`${M} input[placeholder^="SEPT"]`, t);
  const days = () => b.js(`document.querySelector('${M} input[readonly]').value`);
  const enabled = () => b.until(`!document.querySelector('${M} button[type=submit]').disabled`, 4000);
  const disabled = async () => { await sleep(700); return b.js(`document.querySelector('${M} button[type=submit]').disabled`); };
  const submit = () => b.js(`document.querySelector('${M} button[type=submit]').click(); true`);
  const closed = () => b.until(`!document.querySelector('${M}')`);
  const yes = () => b.js(`(() => { const x = [...document.querySelectorAll('button')].filter(e => /^(confirm|yes|proceed|ok)/i.test(e.textContent.trim())); if (!x.length) throw new Error('no confirm button'); x[x.length - 1].click(); return true; })()`);
  const queue = async () => { await b.go('#/'); await b.go('#/leaves'); await b.setVal('input[placeholder^="Search by Employee"]', String(E)); await sleep(1500); };
  const inRow = (text, pick) => b.js(`(() => { const r = [...document.querySelectorAll('tr')].find(x => x.textContent.includes(${JSON.stringify(text)}) && x.querySelector('button')); if (!r) throw new Error('no row ' + ${JSON.stringify(text)}); const t = [...r.querySelectorAll('button')].find(x => ${pick}); if (!t) throw new Error('no button in ' + r.textContent); t.click(); return true; })()`);
  const edit = async (text) => { await inRow(text, `/^Edit/.test(x.title)`); await b.until(`!!document.querySelector('${M} form')`); };
  try {
    // 8. dashboard
    await b.go('#/');
    check('8. dashboard uses the holiday list', await b.until(`/Holidays are not counted as leave/.test(document.body.textContent)`, 10000), (await b.text('.li')).slice(-400));

    // 1. approve
    await queue();
    await inRow('DEC 28-30', `/^Approve/.test(x.textContent.trim()) || /^Approve/.test(x.title)`); await sleep(500); await yes();
    check('1. Approve of a leave that counts a holiday: explained, still pending', await b.until(`/Rizal Day.*not 3\\./.test(document.body.textContent)`) && (await row(counted)).status === 'Pending Approval');

    // 2. cancel
    const b0 = await bal();
    await edit('DEC 25');
    check('2. a holiday-only leave offers "Remove This Leave (holiday only)"', await says(/No need to file a leave.*Remove This Leave \(holiday only\)/) && await disabled(), await b.text(M));
    await b.js(`document.querySelector('${M} p.text-small').textContent = 'For: Sample Employee'; document.querySelectorAll('.toast-item').forEach(t => { t.style.visibility = 'hidden'; }); true`);
    await b.shot(path.join(scratch, 'form_cancel.png'));
    await b.click(`${M} button`, 'Remove This Leave');
    check('2. cancelled', await closed() && (await row(xmas)).status === 'Rejected');
    const b1 = await bal();
    check('2. 1 day back to Force Leave and 1 to VL, no more', near(b1.force_leave - b0.force_leave, 1) && near(b1.vacation_leave - b0.vacation_leave, 1));

    // 3. half day
    await queue(); await edit('JAN 14');
    check('3. a half day opens as 0.5, without a change notice', await enabled() && await days() === '0.5' && !/It will become/.test(await b.text(M)), await b.text(M));
    check('6. the form names the leave it could not compare', await says(/Please check this employee's other leave yourself\. Its dates are not clear: Vacation Leave "14-16"/), await b.text(M));
    await b.setVal(`${M} textarea`, 'new reason'); await submit(); await closed(); await sleep(400);
    check('3. saved with 0.5', near((await row(half)).num_days, 0.5) && (await row(half)).reason === 'new reason');

    // Encode
    await b.go('#/'); await b.go('#/employees');
    await b.setVal('input[placeholder^="Search by ID"]', String(E)); await sleep(1500);
    await b.js(`[...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes(${JSON.stringify(emp.full_name)})).click(); true`); await sleep(700);
    await b.click('.premium-card button', 'Encode Leave Application'); await sleep(600);
    await typed('JAN 20-21, 2027');
    check('5. a typed year is not counted as a day', await b.until(`document.querySelector('${M} input[readonly]').value === '2'`), await days());
    await typed('DEC 14-16 (3 DAYS)');
    check('11. a note is not counted as a day', await b.until(`document.querySelector('${M} input[readonly]').value === '3'`), await days());

    // 10. the day check fails once
    await b.js(`window.__open = XMLHttpRequest.prototype.open; window.__fail = 1; XMLHttpRequest.prototype.open = function (m, u, ...r) { return window.__open.call(this, m, window.__fail && /day-check/.test(u) ? 'http://localhost:1/none' : u, ...r); }; true`);
    b.errors.length = 0;
    await typed('DEC 29-31'); await sleep(1200);
    check('10. while the check fails: the typed count, Submit is on', await days() === '3' && await enabled(), await days());
    await b.js('window.__fail = 0; true'); await submit();
    check('10. Submit asks again and finds the problem', await says(/already has|No need to file a leave|not counted as leave/) && await days() !== '3', await b.text(M));

    // 9. closed month
    await typed('DEC 22');
    check('9. closed-month leave: Submit is off until it is confirmed', await says(/its month is closed.*I already returned those days/) && await disabled());
    await b.js(`document.querySelector('${M} p.text-small').textContent = 'For: Sample Employee'; true`);
    await b.shot(path.join(scratch, 'form_closed.png'));
    await b.js(`document.querySelector('${M} input[type=checkbox]').click(); true`);
    check('9. confirmed: Submit is on', await enabled());
    await typed('DEC 21-22');
    check('9. the confirmation is only for the dates it was given for', await says(/can no longer be edited/) && await disabled() && await b.js(`document.querySelector('${M} input[type=checkbox]').checked`) === false);
    await typed('DEC 22');
    await enabled(); await submit(); check('9. filed', await closed());
    await queue();
    await inRow('DEC 22', `/^Approve/.test(x.textContent.trim()) || /^Approve/.test(x.title)`); await sleep(500); await yes();
    check('9. Approve asks a second time', await b.until(`/Same Date as an Older Leave/.test(document.body.textContent)`));
    await yes(); await sleep(1500);
    const last = (await q("SELECT * FROM leave_applications WHERE employee_id = ? AND inclusive_dates = 'DEC 22' ORDER BY id DESC LIMIT 1", [E]))[0];
    check('9. and is approved', last.status === 'Approved' && near(last.with_pay, 1), last);

    // 6. settings
    await b.go('#/settings'); await b.click('.settings-tab-btn', 'Holidays'); await b.until(`!!document.querySelector('li[data-date="2026-12-08"]')`);
    await b.click('li[data-date="2026-12-08"] button', 'Check leaves');
    check('6. Check leaves shows the leaves it could not read', await says(/not clear.*14-16/, '.hol-affected'), await b.text('.hol-affected'));
    check('no browser errors', b.errors.filter(e => !/ERR_|Network/i.test(e)).length === 0, b.errors);
  } finally { b.close(); }
});
