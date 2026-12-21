// Browser E2E: the note in Edit for an approved leave matches what saving does to the balance.
// Uses the harness of leave-day-guard: real screens, real server, real database, always rolled back.
// usage: node note_ui_test.js <scratch dir>   (needs the Vite dev server on :5173)
const path = require('path');
const { run, browser, check, sleep } = require('../../leave-day-guard/tests/harness');
const scratch = path.resolve(process.argv[2]);
const shots = path.join(__dirname, '../screenshots');
const M = '.modal-content';
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

run(async ({ q, token }) => {
  await q('DELETE FROM holidays');
  const [emp] = await q('SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id WHERE e.is_active = 1 ORDER BY e.id LIMIT 1');
  const E = emp.id;
  await q('DELETE FROM leave_applications WHERE employee_id = ?', [E]);
  // made-up name, so the screenshots show no real employee
  await q("UPDATE employees SET full_name = 'SAMPLE, EMPLOYEE' WHERE id = ?", [E]);
  const add = async (inclusive_dates, num_days, with_pay, without_pay) => (await q('INSERT INTO leave_applications SET ?', [{
    employee_id: E, leave_type: 'Vacation Leave', reason: 'tpyo', status: 'Approved', inclusive_dates, num_days, with_pay, without_pay }])).insertId;
  const row = async (id) => (await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0];
  const vl = async () => Number((await q('SELECT vacation_leave v FROM leave_balances WHERE employee_id = ?', [E]))[0].v);
  const setVl = (v) => q('UPDATE leave_balances SET vacation_leave = ?, leave_w_o_pay = 10 WHERE employee_id = ?', [v, E]);
  const paidId = await add('FEB 1-3', 3, 3, 0);
  const mixedId = await add('FEB 8-10', 3, 1, 2);
  await add('FEB 15', 1, 0, 1);
  const zeroId = await add('FEB 22-24', 3, 0, 0);
  await setVl(5);

  const b = await browser(token, scratch);
  const edit = async (text) => {
    await b.go('#/'); await b.go('#/leaves'); await b.setVal('input[placeholder^="Search by Employee"]', String(E)); await sleep(1500);
    await b.js(`(() => { const r = [...document.querySelectorAll('tr')].find(x => x.textContent.includes(${JSON.stringify(text)}) && x.querySelector('button')); [...r.querySelectorAll('button')].find(x => /^Edit/.test(x.title)).click(); return true; })()`);
    await b.until(`!!document.querySelector('${M} form')`); await sleep(1000);
    return b.text(M);
  };
  const save = async () => {
    await b.until(`!document.querySelector('${M} button[type=submit]').disabled`);
    await b.js(`document.querySelector('${M} button[type=submit]').click(); true`);
    const ok = await b.until(`!document.querySelector('${M}')`); await sleep(500); return ok;
  };
  const EXAMPLE = /1 day goes back to the employee/;
  const REPAY = /Saving any change, even only the reason, works out the pay again from the current balance: if the employee has credits now, days without pay may become paid and be deducted\./;
  const ADDED = /Any balance shown here already has the days of this leave added back/;
  try {
    let t = await edit('FEB 1-3');
    await b.shot(path.join(shots, 'all-paid.png'));
    check('all paid: the example, no pay warning', EXAMPLE.test(t) && ADDED.test(t) && !REPAY.test(t), t);
    await b.setVal(`${M} input[placeholder^="SEPT"]`, 'FEB 1-2'); await sleep(1200);
    check('all paid: the form counts 2 days', await b.js(`document.querySelector('${M} input[readonly]').value`) === '2');
    check('all paid: saved', await save(), await b.text(M));
    check('all paid: 3 -> 2 days, VL 5 -> 6 as the example says', near(await vl(), 6) && near((await row(paidId)).with_pay, 2), [await vl(), await row(paidId)]);

    t = await edit('FEB 15');
    check('all unpaid: "1 day" and the warning, no example', /has 1 day without pay/.test(t) && REPAY.test(t) && !EXAMPLE.test(t) && !ADDED.test(t), t);

    await setVl(5);
    t = await edit('FEB 8-10');
    await b.shot(path.join(shots, 'days-without-pay.png'));
    check('finding 1: 2 days without pay get the warning, no example', /has 2 days without pay/.test(t) && REPAY.test(t) && ADDED.test(t) && !EXAMPLE.test(t), t);
    await b.setVal(`${M} textarea`, 'typo');
    check('finding 1: saved', await save(), await b.text(M));
    const m = await row(mixedId);
    check('finding 1: only the reason changed, VL 5 -> 3 and all 3 days are paid, as the note warns', m.reason === 'typo' && near(await vl(), 3) && near(m.with_pay, 3) && near(m.without_pay, 0), [await vl(), m]);

    await setVl(5);
    t = await edit('FEB 22-24');
    await b.shot(path.join(shots, 'nothing-on-record.png'));
    check('finding 2: 0/0 leave gets its own text, no example', /no paid or unpaid days on record, so no days are given back\. Saving any change may deduct its days/.test(t) && !EXAMPLE.test(t) && !ADDED.test(t), t);
    await b.setVal(`${M} input[placeholder^="SEPT"]`, 'FEB 22-23'); await sleep(1200);
    check('finding 2: saved', await save(), await b.text(M));
    check('finding 2: 3 -> 2 days, VL 5 -> 3 (goes down), as the note warns', near(await vl(), 3) && near((await row(zeroId)).with_pay, 2), [await vl(), await row(zeroId)]);
    check('no browser errors', b.errors.length === 0, b.errors);
  } finally { b.close(); }
});
