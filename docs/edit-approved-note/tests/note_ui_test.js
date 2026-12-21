// Browser E2E: the note in Edit for an approved leave matches what saving does to the balance.
// Uses the harness of leave-day-guard: real screens, real server, real database, always rolled back.
// The pictures show only the form, because the page behind it can show real employees.
// usage: node note_ui_test.js <scratch dir>   (needs the Vite dev server on :5173)
const path = require('path');
const fs = require('fs');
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
  const add = async (inclusive_dates, num_days, with_pay, without_pay, leave_type = 'Vacation Leave') => (await q('INSERT INTO leave_applications SET ?', [{
    employee_id: E, leave_type, reason: 'tpyo', status: 'Approved', inclusive_dates, num_days, with_pay, without_pay }])).insertId;
  const row = async (id) => (await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0];
  const vl = async () => Number((await q('SELECT vacation_leave v FROM leave_balances WHERE employee_id = ?', [E]))[0].v);
  const setVl = (v) => q('UPDATE leave_balances SET vacation_leave = ?, leave_w_o_pay = 10 WHERE employee_id = ?', [v, E]);
  const paidId = await add('FEB 1-3', 3, 3, 0);
  const mixedId = await add('FEB 8-10', 3, 1, 2);
  await add('FEB 15', 1, 0, 1);
  const zeroId = await add('FEB 22-24', 3, 0, 0);
  const wellMixedId = await add('MAR 1-3', 3, 1, 2, 'Wellness Leave');
  const wellZeroId = await add('MAR 8-10', 3, 0, 0, 'Wellness Leave');
  const wl = async () => Number((await q('SELECT wellness_leave v FROM leave_balances WHERE employee_id = ?', [E]))[0].v);
  const setWl = (v) => q('UPDATE leave_balances SET wellness_leave = ? WHERE employee_id = ?', [v, E]);
  await setVl(5);

  const b = await browser(token, scratch);
  // only the form: 12px inside its edge, so nothing of the page behind its round corners is in the picture
  const shot = async (file) => {
    const clip = await b.js(`(() => { const r = document.querySelector('${M}').getBoundingClientRect(); const y = Math.max(0, r.top + 12);
      return { x: r.left + 12, y, width: r.width - 24, height: Math.min(innerHeight, r.bottom - 12) - y, scale: 1 }; })()`);
    const r = await b.cmd('Page.captureScreenshot', { format: 'png', clip });
    fs.writeFileSync(path.join(shots, file), Buffer.from(r.result.data, 'base64'));
  };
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
  const EXAMPLE = /changing 3 days to 2 days gives 1 day back/;
  const REPAY = /If the employee has credits now, saving may deduct them\./;
  const ADDED = /The balances below already include its days/;
  try {
    let t = await edit('FEB 1-3');
    await shot('all-paid.png');
    check('all paid: the example, no pay warning', EXAMPLE.test(t) && !ADDED.test(t) && !REPAY.test(t), t);
    await b.setVal(`${M} input[placeholder^="SEPT"]`, 'FEB 1-2'); await sleep(1200);
    check('all paid: the form counts 2 days', await b.js(`document.querySelector('${M} input[readonly]').value`) === '2');
    check('all paid: saved', await save(), await b.text(M));
    check('all paid: 3 -> 2 days, VL 5 -> 6 as the example says', near(await vl(), 6) && near((await row(paidId)).with_pay, 2), [await vl(), await row(paidId)]);

    t = await edit('FEB 15');
    check('all unpaid: "1 day" and the warning, no example', /has 1 day without pay/.test(t) && REPAY.test(t) && !EXAMPLE.test(t) && !ADDED.test(t), t);

    await setVl(5);
    t = await edit('FEB 8-10');
    await shot('days-without-pay.png');
    check('finding 1: 2 days without pay get the warning, no example', /has 2 days without pay/.test(t) && REPAY.test(t) && !ADDED.test(t) && !EXAMPLE.test(t), t);
    await b.setVal(`${M} textarea`, 'typo');
    check('finding 1: saved', await save(), await b.text(M));
    const m = await row(mixedId);
    check('finding 1: only the reason changed, VL 5 -> 3 and all 3 days are paid, as the note warns', m.reason === 'typo' && near(await vl(), 3) && near(m.with_pay, 3) && near(m.without_pay, 0), [await vl(), m]);

    await setVl(5);
    t = await edit('FEB 22-24');
    await shot('nothing-on-record.png');
    check('finding 2: 0/0 leave gets its own text, no example', /No deducted days are recorded for it\. Saving may deduct its days\./.test(t) && !EXAMPLE.test(t) && !ADDED.test(t), t);
    await b.setVal(`${M} input[placeholder^="SEPT"]`, 'FEB 22-23'); await sleep(1200);
    check('finding 2: saved', await save(), await b.text(M));
    check('finding 2: 3 -> 2 days, VL 5 -> 3 (goes down), as the note warns', near(await vl(), 3) && near((await row(zeroId)).with_pay, 2), [await vl(), await row(zeroId)]);

    // Wellness Leave (and the other types that need credits for every day)
    const NEEDS = /To keep it as Wellness Leave, the employee needs enough credits for all the days\./;
    await setWl(0);
    t = await edit('MAR 1-3');
    await shot('wellness-days-without-pay.png');
    check('wellness, 2 days without pay: says credits are needed for all the days', /has 2 days without pay\. To keep it/.test(t) && NEEDS.test(t) && !REPAY.test(t) && !EXAMPLE.test(t), t);
    await b.setVal(`${M} textarea`, 'typo');
    await b.until(`!document.querySelector('${M} button[type=submit]').disabled`);
    await b.js(`document.querySelector('${M} button[type=submit]').click(); true`);
    check('wellness, 0 credits: the save is refused, as the note says', await b.until(`/Not enough credits in Wellness Leave\\. Remaining: 1\\.000.*Nothing was changed/.test(document.body.textContent)`));
    let w = await row(wellMixedId);
    check('wellness, 0 credits: nothing changed', w.reason === 'tpyo' && w.status === 'Approved' && near(w.with_pay, 1) && near(w.without_pay, 2) && near(await wl(), 0), [await wl(), w]);
    await setWl(2);
    await edit('MAR 1-3'); await b.setVal(`${M} textarea`, 'typo');
    check('wellness, enough credits: saved', await save(), await b.text(M));
    w = await row(wellMixedId);
    check('wellness, enough credits: all 3 days paid, 2 -> 0 credits, as the note says', w.reason === 'typo' && near(w.with_pay, 3) && near(w.without_pay, 0) && near(await wl(), 0), [await wl(), w]);

    await setWl(4);
    t = await edit('MAR 8-10');
    check('wellness 0/0: no days given back, credits needed', /No deducted days are recorded for it\. To keep it/.test(t) && NEEDS.test(t) && !EXAMPLE.test(t), t);
    await b.setVal(`${M} textarea`, 'typo');
    check('wellness 0/0: saved', await save(), await b.text(M));
    check('wellness 0/0: 4 -> 1 credits, as the note says', near(await wl(), 1) && near((await row(wellZeroId)).with_pay, 3), [await wl(), await row(wellZeroId)]);
    await q('UPDATE leave_balances SET force_leave = 2, vacation_leave = 10 WHERE employee_id = ?', [E]);
    await add('MAR 15-17', 3, 3, 0, 'Force Leave');
    t = await edit('MAR 15-17');
    check('force, all paid: the balances shown include its days', EXAMPLE.test(t) && ADDED.test(t) && /Force Leave left: 5 \/ 5 · VL balance: 13\.000/.test(t), t);
    check('no browser errors', b.errors.length === 0, b.errors);
  } finally { b.close(); }
});
