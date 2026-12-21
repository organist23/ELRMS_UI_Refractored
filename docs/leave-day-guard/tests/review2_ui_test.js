// Browser E2E for the 8 findings of the second code review (docs/leave-day-guard/REVIEW-FIXES.md). Rolled back.
// usage: node review2_ui_test.js <scratch dir>   (needs the Vite dev server on :5173)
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
  await q('UPDATE leave_balances SET vacation_leave = vacation_leave - 0.5 WHERE employee_id = ?', [E]);
  const half = await add('JAN 14', 0.5, { status: 'Approved', with_pay: 0.5 });
  const week = await add('JAN 18-24', 7);
  const sunday = await add('JAN 31', 1);
  await add('FEB 1-3', 3, { status: 'Approved', with_pay: 1, without_pay: 2 });

  const b = await browser(token, scratch);
  const days = () => b.js(`document.querySelector('${M} input[readonly]').value`);
  const daysAre = (n) => b.until(`document.querySelector('${M} input[readonly]').value === '${n}'`, 6000);
  const enabled = () => b.until(`!document.querySelector('${M} button[type=submit]').disabled`, 4000);
  const submit = () => b.js(`document.querySelector('${M} button[type=submit]').click(); true`);
  const closed = () => b.until(`!document.querySelector('${M}')`);
  const pick = (i, v) => b.setVal(`${M} .form-group:nth-child(${i}) input[type=date]`, v);
  const edit = async (text) => {
    await b.go('#/'); await b.go('#/leaves'); await b.setVal('input[placeholder^="Search by Employee"]', String(E)); await sleep(1500);
    await b.js(`(() => { const r = [...document.querySelectorAll('tr')].find(x => x.textContent.includes(${JSON.stringify(text)}) && x.querySelector('button')); [...r.querySelectorAll('button')].find(x => /^Edit/.test(x.title)).click(); return true; })()`);
    await b.until(`!!document.querySelector('${M} form')`); await sleep(1000);
  };
  try {
    // the note at the top of Edit
    await edit('JAN 14');
    check('note: what to do, an example, and why the balance is higher', /click Save Changes.*1 day goes back to the employee\. Any balance shown here already has the days of this leave added back/.test(await b.text(M)), await b.text(M));
    await edit('FEB 1-3');
    check('note: a leave with days without pay gets no promise of returned days', /This leave has 2 days without pay, so making it shorter may not add days back/.test(await b.text(M)) && !/1 day goes back/.test(await b.text(M)), await b.text(M));

    // 1. only the leave type of a half day
    const b0 = await bal();
    await edit('JAN 14'); await b.setVal(`${M} select`, 'Sick Leave'); await sleep(1000);
    check('1. a half day stays 0.5 when only the leave type changes', await days() === '0.5', await days());
    await enabled(); await submit(); await closed(); await sleep(500);
    const b1 = await bal(); const h = await row(half);
    check('1. saved and approved again: VL +0.5, SL -0.5', h.leave_type === 'Sick Leave' && h.status === 'Approved' && near(h.num_days, 0.5) && near(b1.vacation_leave - b0.vacation_leave, 0.5) && near(b0.sick_leave - b1.sick_leave, 0.5), h);

    // 3. only the reason of a leave with typed Sundays
    await edit('JAN 18-24');
    check('3. a leave filed as 7 days with its Sunday opens as 7', await days() === '7' && !/It will become/.test(await b.text(M)), await days());
    await b.setVal(`${M} select`, 'Maternity Leave').catch(() => {}); await b.setVal(`${M} select`, 'Vacation Leave');
    await b.setVal(`${M} textarea`, 'new reason'); await sleep(800); await enabled(); await submit(); await closed(); await sleep(400);
    check('3. saved with 7', near((await row(week)).num_days, 7) && (await row(week)).reason === 'new reason');
    await edit('JAN 31');
    check('3. a Sunday filed as 1 day can be edited', await days() === '1' && await enabled() && !/Remove This Leave/.test(await b.text(M)), await b.text(M));
    await b.setVal(`${M} textarea`, 'new reason'); await submit(); await closed(); await sleep(400);
    check('3. saved with 1', near((await row(sunday)).num_days, 1) && (await row(sunday)).reason === 'new reason');

    // 2. typed first, then picked
    await b.go('#/'); await b.go('#/employees');
    await b.setVal('input[placeholder^="Search by ID"]', String(E)); await sleep(1500);
    await b.js(`[...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes(${JSON.stringify(emp.full_name)})).click(); true`); await sleep(700);
    await b.click('.premium-card button', 'Encode Leave Application'); await sleep(600);
    const text = (t) => b.setVal(`${M} input[placeholder^="SEPT"]`, t);
    await text('FEB 8-14');
    check('2. typed: 7 days, as before', await daysAre(7), await days());
    await pick(1, '2027-02-08'); await pick(2, '2027-02-14'); await sleep(1000);
    check('2. then the same range picked: 6 days, without the Sunday', await days() === '6', await days());

    // 5, 7. refused in the form
    await pick(1, ''); await pick(2, '');
    for (const t of ['DEC 16-14', 'DEC 24-31, 1-2']) {
      await text(t); await sleep(1000);
      check(`5/7. "${t}" is explained and cannot be submitted`, await b.js(`document.querySelector('${M} button[type=submit]').disabled`) && /check the dates/.test(await b.text(M)), await b.text(M));
    }
    check('no browser errors', b.errors.length === 0, b.errors);
  } finally { b.close(); }
});
