// Browser E2E: the Encode / Edit leave form with holidays and duplicates. Everything is rolled back.
// usage: node form_ui_test.js <scratch dir>   (needs the Vite dev server on :5173)
const path = require('path');
const { run, browser, check, sleep } = require('./harness');
const scratch = path.resolve(process.argv[2]);
const M = '.modal-content';
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

run(async ({ q, token }) => {
  await q('DELETE FROM holidays');
  const [emp] = await q(`SELECT e.id, e.full_name, b.* FROM employees e JOIN leave_balances b ON b.employee_id = e.id
    WHERE e.is_active = 1 AND e.sex = 'Female' AND b.vacation_leave >= 6 AND b.sick_leave >= 4 AND b.force_leave >= 3 AND b.maternity_leave >= 5
    AND NOT EXISTS (SELECT 1 FROM leave_applications l WHERE l.employee_id = e.id AND l.status <> 'Rejected' AND (l.inclusive_dates LIKE '%DEC%' OR l.date_to >= '2026-12-01')) ORDER BY e.id LIMIT 1`);
  const E = emp.id;
  const bal = async (id = E) => (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [id]))[0];
  const last = async () => (await q('SELECT * FROM leave_applications WHERE employee_id = ? ORDER BY id DESC LIMIT 1', [E]))[0];
  const count = async () => (await q('SELECT COUNT(*) n FROM leave_applications'))[0].n;
  const b = await browser(token, scratch);
  const days = () => b.js(`document.querySelector('${M} input[readonly]').value`);
  const ready = () => b.until(`!!document.querySelector('${M}') && !document.querySelector('${M} button[type=submit]').disabled`, 5000);
  const locked = async () => { await sleep(900); return b.js(`document.querySelector('${M} button[type=submit]').disabled`); };
  const says = (re) => b.until(`${re}.test(document.querySelector('${M}')?.textContent || '')`, 5000);
  const dates = async (from, to) => { await b.setVal(`${M} input[type=date]`, from); await sleep(100); await b.js(`(() => { const el = document.querySelectorAll('${M} input[type=date]')[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '${to}'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); };
  const typed = (t) => b.setVal(`${M} input[placeholder^="SEPT"]`, t);
  const type = (t) => b.setVal(`${M} select`, t);
  const submit = () => b.js(`document.querySelector('${M} button[type=submit]').click(); true`);
  const closed = () => b.until(`!document.querySelector('${M}')`);
  const picture = async (name) => { await b.js(`document.querySelector('${M} p.text-small').textContent = 'For: Sample Employee'; document.querySelectorAll('.toast-item').forEach(t => { t.style.visibility = 'hidden'; }); true`); await b.shot(path.join(scratch, name)); };
  const openEncode = async () => {
    await b.go('#/'); await b.go('#/employees');
    await b.setVal('input[placeholder^="Search by ID"]', String(E)); await sleep(1500);
    await b.js(`[...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes(${JSON.stringify(emp.full_name)})).click(); true`); await sleep(700);
    await b.click('.premium-card button', 'Encode Leave Application'); await sleep(600);
  };
  const openEdit = async (employeeId, text) => {
    await b.go('#/'); await b.go('#/leaves');
    await b.setVal('input[placeholder^="Search by Employee"]', String(employeeId)); await sleep(1800);
    await b.js(`(() => { const r = [...document.querySelectorAll('tr')].find(x => x.textContent.includes(${JSON.stringify(text)}) && x.querySelector('button[title^="Edit"]')); if (!r) throw new Error('row not found: ' + ${JSON.stringify(text)}); r.querySelector('button[title^="Edit"]').click(); return true; })()`);
    await b.until(`!!document.querySelector('${M} form')`);
  };
  try {
    // ---------- Encode ----------
    await openEncode();
    check('Encode opens empty: 1 day, nothing asked yet', await days() === '1' && !/not counted as leave|⚠/.test(await b.text(M)), await b.text(M));
    await dates('2026-12-21', '2026-12-22');
    check('ordinary dates: 2 days and Submit is on, no messages', await ready() && await days() === '2' && !/not counted as leave|⚠/.test(await b.text(M)), await b.text(M));
    await dates('2026-12-23', '2026-12-25');
    check('DEC 23-25: 2 days, "Holiday, not counted as leave: Dec 25 (Christmas Day)"', await says(/Holiday, not counted as leave: Dec 25 \(Christmas Day\)/) && await days() === '2', await b.text(M));
    await picture('form_holiday.png');
    await type('Maternity Leave');
    check('Maternity Leave: 3 days again, no holiday note', await ready() && await days() === '3' && !/not counted as leave/.test(await b.text(M)), await days());
    await type('Vacation Leave');
    check('back to Vacation Leave: 2 days', await says(/Christmas Day/) && await days() === '2');
    await dates('2026-12-30', '2026-12-31');
    check('only holidays: explained, Submit is off', await says(/No need to file a leave/) && await days() === '0' && await locked() && !/Sunday only/.test(await b.text(M)), await b.text(M));
    await dates('2026-12-27', '2026-12-27');
    check('Sunday only: the original message, Submit is off', await says(/Sunday only/) && await locked());
    await dates('', ''); await typed('14-16');
    check('dates without a month: asks for it, Submit is off', await says(/Type the month first/) && await locked());
    await dates('2026-12-23', '2026-12-25'); await ready();
    const n0 = await count();
    await b.js(`(() => { const s = document.querySelector('${M} button[type=submit]'); s.click(); s.click(); s.click(); return true; })()`);
    check('submitted: the form closes', await closed()); await sleep(500);
    let row = await last();
    check('a triple click stores one leave: 2 days, text as typed', await count() === n0 + 1 && near(row.num_days, 2) && row.inclusive_dates === 'DEC 23-25', row);
    check('and shows no error', !/already has/.test(await b.text('body')));

    await openEncode();
    await type('Sick Leave'); await typed('DEC 22-23');
    check('duplicate: names the existing leave, Submit is off', await says(/This employee already has a leave on Dec 23, 2026: Vacation Leave \(DEC 23-25, Pending Approval\)\. Choose other dates, or edit that leave\./) && await locked(), await b.text(M));
    await picture('form_duplicate.png');
    const n1 = await count();
    await typed('DEC 23'); await submit(); // at once, before the check has answered
    check('submitting a duplicate at once: explained in the form, not sent', await says(/on Dec 23, 2026/) && await count() === n1 && b.writes.filter(w => /apply/.test(w)).length === 1, b.writes);
    await typed('DEC 22');
    check('changing to a free day clears it', await ready() && !/Duplicate/.test(await b.text(M)));
    await submit(); await closed(); await sleep(400);
    check('ordinary leave is stored as before', near((await last()).num_days, 1) && (await last()).leave_type === 'Sick Leave');
    const sick = (await last()).id;

    await b.go(`#/employees/${encodeURIComponent(E)}/leave-card`); await sleep(1000);
    await b.click('.no-print button', 'Encode Leave Application'); await sleep(600);
    await typed('DEC 23');
    check('Leave Card > Encode: same check', await says(/already has/) && await locked());

    // ---------- Edit, pending ----------
    await openEdit(E, 'DEC 22');
    check('Edit pending: opens without a conflict with itself', await ready() && !/Duplicate|⚠/.test(await b.text(M)), await b.text(M));
    await typed('DEC 22-23');
    check('Edit pending: duplicate is shown, Save is off', await says(/already has/) && await locked());
    await typed('DEC 28-31'); 
    check('Edit pending: holidays left out, "was 1 day ... will become 2 days"', await says(/This leave was 1 day\. It will become 2 days when you save/) && /Rizal Day/.test(await b.text(M)) && await days() === '2', await b.text(M));
    await submit(); await closed(); await sleep(400);
    row = (await q('SELECT * FROM leave_applications WHERE id = ?', [sick]))[0];
    check('Edit pending: saved with 2 days', near(row.num_days, 2) && row.inclusive_dates === 'DEC 28-31', row);

    // ---------- Edit, approved: the real leave #993 (Force Leave DEC 23-25, 3 days) ----------
    const [old] = await q("SELECT * FROM leave_applications WHERE id = 993 AND num_days = 3 AND status = 'Approved'");
    if (!old) console.log('SKIP  leave #993 was corrected already');
    else {
      const b0 = await bal(old.employee_id);
      await openEdit(old.employee_id, 'DEC 23-25');
      check('#993: the new count is shown before saving (3 to 2)', await says(/This leave was 3 days\. It will become 2 days when you save/) && await ready(), await b.text(M));
      await picture('form_edit_recount.png');
      await typed('DEC 22-23');
      check('#993: a duplicate is refused in the form, nothing is undone', await says(/already has .*DECEMBER 21-23, 28-29/) && await locked() && !b.writes.some(w => /undo/.test(w)));
      await typed('DEC 23-25');
      await submit(); // at once, before the check has answered: still saved with the new count
       check('#993: saved', await closed()); await sleep(500);
      const [now] = await q('SELECT * FROM leave_applications WHERE id = 993');
      const b1 = await bal(old.employee_id);
      check('#993: approved again with 2 days paid; 1 day back to Force Leave and VL', now.status === 'Approved' && near(now.with_pay, 2) && near(b1.force_leave - b0.force_leave, 1) && near(b1.vacation_leave - b0.vacation_leave, 1), { now, b0, b1 });
    }

    // ---------- the day check cannot be reached ----------
    await openEncode();
    await b.js(`window.__open = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { return window.__open.call(this, m, /day-check/.test(u) ? 'http://localhost:1/none' : u, ...r); }; true`);
    b.errors.length = 0;
    await typed('DEC 23-24'); // Dec 23 is taken by the first leave
    check('check unavailable: the form still works', await ready() && await days() === '2');
    await submit();
    check('and the server still refuses the duplicate', await b.until(`/already has/.test(document.body.textContent)`) && !!(await b.text(M)));
    check('no browser errors', b.errors.filter(e => !/ERR_|Network/i.test(e)).length === 0, b.errors);
  } finally { b.close(); }
});
