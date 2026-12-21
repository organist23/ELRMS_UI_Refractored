// API E2E: Approve refuses a leave whose credits do not cover all the days. usage: node approve_credit_api_test.js
// Harness of leave-day-guard: real server on :5001, real database, always rolled back.
const { run, check } = require('../../leave-day-guard/tests/harness');
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

run(async ({ call, q }) => {
  await q('DELETE FROM holidays'); // rolled back
  const [{ id: E }] = await q('SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id WHERE e.is_active = 1 ORDER BY e.id LIMIT 1');
  const clear = () => q('DELETE FROM leave_applications WHERE employee_id = ?', [E]);
  const set = (values) => q('UPDATE leave_balances SET ? WHERE employee_id = ?', [values, E]);
  const bal = async () => { const b = (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [E]))[0]; delete b.last_updated; return b; };
  const row = async (id) => (await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0];
  const add = async (leave_type, inclusive_dates, num_days, o = {}) => (await q('INSERT INTO leave_applications SET ?', [{ employee_id: E, leave_type, inclusive_dates, num_days, reason: 't', status: 'Pending Approval', ...o }])).insertId;
  const ledger = async () => JSON.stringify((await q("SELECT COUNT(*) n, MAX(id) last FROM ledger WHERE employee_id = ?", [E]))[0]);
  const approve = (id, more = { manual: true }) => call('POST', '/leaves/approve', { application_id: id, ...more });
  const state = async (id) => JSON.stringify([await bal(), await row(id), await ledger()]);
  const refused = async (name, id, text, more) => {
    const before = await state(id); const r = await approve(id, more);
    check(`${name}: refused`, r.status === 400 && text.test(r.data.error) && !r.data.can_confirm, r);
    check(`${name}: leave, balances and ledger unchanged`, before === await state(id));
  };

  // 1. the reported case, filed through the app's own route
  await clear(); await set({ wellness_leave: 3 });
  const file = (inclusive_dates) => call('POST', '/leaves/apply', { employee_id: E, leave_type: 'Wellness Leave', date_from: '', date_to: '', reason: 't', inclusive_dates, num_days: 3 });
  const f = [await file('MAR 1-3'), await file('MAR 8-10')];
  check('two 3-day leaves can be filed with 3 credits, as before', f.every(r => r.status === 200), f);
  const [a, b] = (await q('SELECT id FROM leave_applications WHERE employee_id = ? ORDER BY id', [E])).map(r => r.id);
  let r = await approve(a);
  check('exactly enough credits: approved, 3 paid, 0 left', r.status === 200 && near((await row(a)).with_pay, 3) && near((await row(a)).without_pay, 0) && near((await bal()).wellness_leave, 0), r);
  await refused('0 credits left', b, /^Not enough credits in Wellness Leave\. Remaining: 0\.000, needed: 3\.000\. Reject this leave\.$/);
  await refused('0 credits left, without manual', b, /Not enough credits in Wellness Leave/, {});
  r = await call('POST', '/leaves/reject', { application_id: b });
  check('the refused leave can be rejected, credits stay 0', r.status === 200 && (await row(b)).status === 'Rejected' && near((await bal()).wellness_leave, 0), r);

  // 2. every type that needs full credits
  for (const [type, field] of [['Special Leave', 'special_leave'], ['Wellness Leave', 'wellness_leave'], ['Solo Parent Leave', 'solo_parent_leave'], ['Maternity Leave', 'maternity_leave'], ['Paternity Leave', 'paternity_leave'], ['Special Benefits for Women', 'special_benefits_for_women']]) {
    await clear(); await set({ [field]: 1.5 });
    await refused(`${type}, 1.5 credits for 2 days`, await add(type, 'MAR 1-2', 2), new RegExp(`^Not enough credits in ${type}\\. Remaining: 1\\.500, needed: 2\\.000\\. Click Edit to shorten the leave, or Reject it\\.$`));
    await set({ [field]: 2 });
    const id = await add(type, 'MAR 8-9', 2); r = await approve(id);
    check(`${type}, 2 credits for 2 days: approved with pay`, r.status === 200 && near((await row(id)).with_pay, 2) && near((await bal())[field], 0), r);
  }

  // 3. Vacation, Sick and Force Leave as before
  for (const [type, field] of [['Vacation Leave', 'vacation_leave'], ['Sick Leave', 'sick_leave'], ['Force Leave', 'force_leave']]) {
    await clear(); await set({ vacation_leave: 10, sick_leave: 10, [field]: 1, leave_w_o_pay: 0 });
    const id = await add(type, 'MAR 1-3', 3); r = await approve(id); const l = await row(id);
    check(`${type}, 1 credit for 3 days: still approved as 1 paid, 2 without pay`, r.status === 200 && near(l.with_pay, 1) && near(l.without_pay, 2) && near((await bal())[field], 0) && near((await bal()).leave_w_o_pay, 2), [r, l]);
  }

  // 4. an approved leave with days without pay (like the existing ones), undone
  await clear(); await set({ wellness_leave: 0, leave_w_o_pay: 1 });
  const old = await add('Wellness Leave', 'MAR 1-3', 3, { status: 'Approved', with_pay: 2, without_pay: 1 });
  await call('POST', '/leaves/undo', { application_id: old });
  await refused('undone, then the Approve button', old, /Remaining: 2\.000, needed: 3\.000\. Click Edit to shorten/);
  r = await approve(old, {});
  check('put back by Edit or Remove (not manual): approved again as 2 paid, 1 without pay', r.status === 200 && near((await row(old)).with_pay, 2) && near((await row(old)).without_pay, 1), r);
  await call('POST', '/leaves/undo', { application_id: old });
  r = await call('PUT', `/leaves/${old}/details`, { leave_type: 'Wellness Leave', num_days: 2, inclusive_dates: 'MAR 1-2', date_from: null, date_to: null, reason: 't' });
  const r2 = await approve(old);
  check('shortened to 2 days with Edit: the Approve button works', r.status === 200 && r2.status === 200 && near((await row(old)).with_pay, 2) && near((await row(old)).without_pay, 0), [r, r2]);

  // 5. at the same moment
  await clear(); await set({ wellness_leave: 3 });
  const two = [await add('Wellness Leave', 'MAR 1-3', 3), await add('Wellness Leave', 'MAR 8-10', 3)];
  const both = await Promise.all(two.map(id => approve(id)));
  check('two approvals at once: one approved, one refused, credits 0', both.map(x => x.status).sort().join() === '200,400' && near((await bal()).wellness_leave, 0), both);
});
