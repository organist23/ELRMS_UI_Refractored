// API E2E: duplicate leaves and holidays when a leave is filed or edited. usage: node guard_api_test.js
// Edits of approved leaves run the app's own client/src/utils/corrections.js against the test server.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { run, check, root, serverDir } = require('./harness');

run(async ({ call, q, token }) => {
  await q('DELETE FROM holidays'); // rolled back; only automatic holidays from here
  const [emp, other] = await q(`SELECT e.id, b.* FROM employees e JOIN leave_balances b ON b.employee_id = e.id
    WHERE e.is_active = 1 AND b.vacation_leave BETWEEN 6 AND 60 AND b.sick_leave >= 4 AND b.force_leave >= 3 AND b.special_leave >= 2 ORDER BY e.id LIMIT 2`);
  const E = emp.id;
  await q('DELETE FROM leave_applications WHERE employee_id IN (?, ?)', [E, other.id]); // rolled back; a clean calendar
  const bal = async () => (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [E]))[0];
  const mine = () => q('SELECT * FROM leave_applications WHERE employee_id = ? ORDER BY id', [E]);
  const file = (inclusive_dates, num_days, o = {}) => call('POST', '/leaves/apply', { employee_id: E, leave_type: 'Vacation Leave', date_from: '', date_to: '', reason: 't', inclusive_dates, num_days, ...o });
  const lastId = async () => (await mine()).at(-1).id;
  const refused = (name, r, re) => check(name, r.status === 400 && re.test(r.data?.error), r);
  const accepted = (name, r) => check(name, r.status === 200, r);
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

  // ---------- CORE: the same results with and without the guard ----------
  const express = require(path.join(serverDir, 'node_modules/express'));
  const plain = express(); // the original handlers alone
  plain.use(express.json()); plain.use(require(path.join(serverDir, 'routes/leaves')));
  const plainServer = await new Promise(r => { const s = plain.listen(5002, '127.0.0.1', () => r(s)); });
  const callPlain = async (m, u, b) => { const r = await fetch('http://127.0.0.1:5002/api' + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, data: await r.json() }; };
  const scenario = async (send) => {
    await q('SAVEPOINT scenario');
    const log = [];
    const step = async (u, b) => log.push([u, await send('POST', u, b)]);
    const maxLedger = (await q('SELECT MAX(id) m FROM ledger'))[0].m;
    const vl = Math.ceil(Number(emp.vacation_leave)) + 3; // more than the balance: part without pay
    for (const [leave_type, inclusive_dates, num_days, actions] of [
      ['Sick Leave', 'JAN 11-13', 3, ['approve', 'undo', 'approve']], ['Force Leave', 'JAN 14-15', 2, ['approve', 'undo', 'approve']],
      ['Force Leave', 'JAN 18', 1, ['reject']], ['Special Leave', 'JAN 19', 1, ['reject']], ['Special Leave', 'JAN 20', 1, ['approve']],
      ['Vacation Leave', 'FEB 1 - JUN 1', vl, ['approve', 'undo', 'approve']],
      ['Sick Leave', 'JAN 25', 0, []], ['Nope Leave', 'JAN 25', 1, []], ['Force Leave', 'JAN 25', 6, []],
    ]) {
      await step('/leaves/apply', { employee_id: E, leave_type, inclusive_dates, num_days, reason: 'core', date_from: '', date_to: '' });
      const id = log.at(-1)[1].status === 200 ? await lastId() : null;
      for (const a of actions) await step(`/leaves/${a}`, { application_id: id });
    }
    const b = await bal(); delete b.last_updated;
    const ledger = await q('SELECT * FROM ledger WHERE id > ? ORDER BY id', [maxLedger]);
    ledger.forEach(l => { delete l.id; delete l.action_date; });
    const apps = await mine(); apps.forEach(a => { delete a.id; delete a.applied_at; });
    await q('ROLLBACK TO SAVEPOINT scenario');
    return { log, b, ledger, apps };
  };
  const without = await scenario(callPlain);
  const withGuard = await scenario(call);
  plainServer.close();
  check(`CORE: ${without.log.length} apply/approve/undo/reject calls answer the same with and without the guard`, JSON.stringify(without.log) === JSON.stringify(withGuard.log), { without: without.log, withGuard: withGuard.log });
  check(`CORE: same balances, same ${without.ledger.length} ledger rows, same stored leaves`, without.ledger.length > 8 && JSON.stringify([without.b, without.ledger, without.apps]) === JSON.stringify([withGuard.b, withGuard.ledger, withGuard.apps]));
  check('CORE: the comparison includes pay split into with and without pay', without.apps.some(a => Number(a.with_pay) > 0 && Number(a.without_pay) > 0), without.apps);

  // ---------- duplicates when filing ----------
  accepted('file VL JAN 11-13', await file('JAN 11-13', 3));
  refused('same dates again', await file('JAN 11-13', 3), /already has a leave on Jan 11, 2027.*: Vacation Leave \(JAN 11-13, Pending Approval\)/);
  refused('another leave type on one of the days', await file('JAN 13-15', 3, { leave_type: 'Sick Leave' }), /already has a leave on Jan 13, 2027: /);
  refused('Date From / Date To only', await file('', 1, { date_from: '2027-01-12', date_to: '2027-01-12' }), /already has/);
  refused('one shared day inside a list', await file('JAN 8, 12, 20', 3), /on Jan 12, 2027/);
  refused('a range over two months, as the form writes it', await file('DEC 29 - JAN 11', 1, { date_from: '2026-12-29', date_to: '2027-01-11' }), /on Jan 11, 2027/);
  check('nothing was stored by the refused ones', (await mine()).length === 1);
  accepted('next day is free', await file('JAN 14', 1));
  accepted('same days, another employee', await file('JAN 11-13', 3, { employee_id: other.id }));
  const first = (await mine())[0].id;
  accepted('approve JAN 11-13', await call('POST', '/leaves/approve', { application_id: first }));
  refused('an approved leave blocks too', await file('JAN 12', 1), /on Jan 12, 2027: Vacation Leave \(JAN 11-13, Approved\)/);
  await call('POST', '/leaves/reject', { application_id: await lastId() });
  accepted('a rejected leave does not block', await file('JAN 14', 1));
  refused('dates without a month', await file('14-16', 3), /Type the month first/);

  // ---------- double click ----------
  const twice = await Promise.all([file('JAN 18', 1), file('JAN 18', 1), file('JAN 18', 1)]);
  check('three identical requests at once: exactly one is stored', twice.filter(r => r.status === 200).length === 1 && twice.filter(r => /already has/.test(r.data.error)).length === 2, twice);
  accepted('the queue is free again', await file('JAN 19', 1));

  // ---------- holidays when filing ----------
  refused('DEC 23-25 as 3 days', await file('DEC 23-25', 3, { leave_type: 'Force Leave' }), /Dec 25, 2026 is a holiday \(Christmas Day\)\. This leave should be 2 days, not 3\./);
  accepted('DEC 23-25 as 2 days', await file('DEC 23-25', 2, { leave_type: 'Force Leave' }));
  const fl = await lastId();
  const b0 = await bal();
  await call('POST', '/leaves/approve', { application_id: fl });
  const b1 = await bal();
  const row = (await mine()).at(-1);
  check('approve: 2 days with pay, 0 without pay, FL -2 and VL -2; the text stays as typed', near(row.with_pay, 2) && near(row.without_pay, 0) && near(b0.force_leave - b1.force_leave, 2) && near(b0.vacation_leave - b1.vacation_leave, 2) && near(b0.leave_w_o_pay, b1.leave_w_o_pay) && row.inclusive_dates === 'DEC 23-25', row);
  refused('holidays only', await file('DEC 30-31', 2), /No need to file a leave\. Dec 30, 2026 is a holiday \(Rizal Day\); Dec 31, 2026/);
  accepted('a leave that only shares the holiday Dec 25 is not a duplicate', await file('DEC 25-26', 1));
  if (emp.maternity_leave > 5) accepted('Maternity Leave counts the holiday', await file('NOV 29 - DEC 1', 3, { leave_type: 'Maternity Leave', date_from: '2027-11-29', date_to: '2027-12-01' }));
  await call('POST', '/holidays', { date: '2027-01-22', name: 'Town Fiesta' });
  refused('a holiday added in Settings counts', await file('JAN 21-22', 2), /Town Fiesta/);
  await call('PUT', '/holidays/automatic', { date: '2026-12-31', active: false });
  accepted('a holiday turned off is an ordinary day', await file('DEC 31', 1));

  // ---------- edit a pending leave ----------
  accepted('file JAN 27', await file('JAN 27', 1));
  const p = await lastId();
  const edit = (id, inclusive_dates, num_days, o = {}) => call('PUT', `/leaves/${id}/details`, { leave_type: 'Vacation Leave', date_from: null, date_to: null, reason: 'e', edit_context: 'Pending Approval', inclusive_dates, num_days, ...o });
  accepted('edit: only the reason', await edit(p, 'JAN 27', 1));
  refused('edit onto another leave', await edit(p, 'JAN 12-13', 2), /already has/);
  refused('edit with a holiday counted', await edit(p, 'JAN 21-22', 2), /Town Fiesta/);
  refused('edit to dates without a month', await edit(p, '27', 1), /Type the month first/);
  check('refused edits changed nothing', (await mine()).at(-1).inclusive_dates === 'JAN 27');
  accepted('edit overlapping only itself', await edit(p, 'JAN 27-28', 2));
  const race = await Promise.all([file('FEB 2', 1), edit(p, 'FEB 2', 1)]);
  check('file and edit onto the same day at once: only one wins', race.filter(r => r.status === 200).length === 1, race);

  // ---------- edit an approved leave with the app's own code ----------
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(root, 'client/src/utils/dateInput.js'), path.join(tmp, 'dateInput.js'));
  fs.writeFileSync(path.join(tmp, 'api.js'), 'export default globalThis.__api;');
  fs.writeFileSync(path.join(tmp, 'corrections.js'), fs.readFileSync(path.join(root, 'client/src/utils/corrections.js'), 'utf8').replace("'./api'", "'./api.js'").replace("'./dateInput'", "'./dateInput.js'"));
  const sent = []; let failApprove = 0;
  const send = async (m, u, b) => {
    sent.push(`${m} ${u}`);
    if (u === '/leaves/approve' && failApprove-- > 0) throw Object.assign(new Error('x'), { response: { data: { error: 'Approve failed (test)' } } });
    const r = await call(m, u, JSON.parse(JSON.stringify(b)));
    if (r.status >= 400) throw Object.assign(new Error('x'), { response: r });
    return r;
  };
  globalThis.__api = { post: (u, b) => send('POST', u, b), put: (u, b) => send('PUT', u, b) };
  const { editApprovedLeave } = await import(pathToFileURL(path.join(tmp, 'corrections.js')).href);
  const appRow = async (id) => JSON.parse(JSON.stringify((await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0]));
  const editApproved = async (id, details) => { sent.length = 0; const a = await appRow(id); try { await editApprovedLeave(a, { leave_type: a.leave_type, date_from: '', date_to: '', reason: 'e', ...details }); return ''; } catch (e) { return e.message; } };

  let b = await bal();
  let msg = await editApproved(first, { inclusive_dates: 'JAN 18-19', num_days: 2 });
  check('approved: a duplicate is refused before Undo, nothing changed', /already has.*Nothing was changed/.test(msg) && sent.length === 1 && (await appRow(first)).status === 'Approved' && JSON.stringify(b) === JSON.stringify(await bal()), { msg, sent });
  msg = await editApproved(first, { inclusive_dates: 'JAN 20-22', num_days: 3 });
  check('approved: a counted holiday is refused before Undo', /Town Fiesta.*Nothing was changed/.test(msg) && sent.length === 1, { msg, sent });
  msg = await editApproved(first, { inclusive_dates: 'JAN 20-22', num_days: 2 });
  let a = await appRow(first);
  check('approved: valid new dates are saved and approved again, 3 days become 2', msg === '' && a.status === 'Approved' && near(a.with_pay, 2) && near((await bal()).vacation_leave - b.vacation_leave, 1), { msg, a });

  // Old leaves from before this feature: a duplicate, and one charged for a holiday (stored directly)
  const old = async (text, days) => (await q("INSERT INTO leave_applications (employee_id, leave_type, num_days, inclusive_dates, reason, status, with_pay) VALUES (?, 'Vacation Leave', ?, ?, 'old', 'Pending Approval', ?)", [E, days, text, days])).insertId; // with_pay: approved before
  const dup = await old('JAN 18', 1);
  await call('POST', '/leaves/approve', { application_id: dup });
  msg = await editApproved(dup, { inclusive_dates: 'JAN 18', num_days: 1, reason: 'fixed reason' });
  check('old duplicate: the reason can be corrected when the days stay the same', msg === '' && (await appRow(dup)).reason === 'fixed reason', msg);
  const hol = await old('NOV 29-30', 2); // Bonifacio Day is Nov 30; Nov 29, 2026 is a Sunday
  await q("UPDATE leave_applications SET inclusive_dates = 'DEC 7-9', num_days = 3 WHERE id = ?", [hol]);
  await call('POST', '/leaves/approve', { application_id: hol });
  b = await bal();
  check('old leave charged for a holiday: saving 3 days again is refused', /Immaculate Conception.*should be 2 days, not 3/.test(await editApproved(hol, { inclusive_dates: 'DEC 7-9', num_days: 3 })));

  // Approve fails after the new details were saved: the original values must go back, holiday and all
  failApprove = 1;
  msg = await editApproved(hol, { inclusive_dates: 'DEC 7-9', num_days: 2 });
  a = await appRow(hol);
  check('Approve fails: the old leave is put back and approved again, balances as before', /original leave was approved again/.test(msg) && a.status === 'Approved' && near(a.num_days, 3) && near((await bal()).vacation_leave, b.vacation_leave), { msg, a });
  failApprove = 0;
  msg = await editApproved(hol, { inclusive_dates: 'DEC 7-9', num_days: 2 });
  check('recount to 2 days: 1 day goes back to VL', msg === '' && near((await bal()).vacation_leave - b.vacation_leave, 1), msg);
  check('the put-back rule cannot be used to edit an approved leave back to 3 days', /not 3\./.test(await editApproved(hol, { inclusive_dates: 'DEC 7-9', num_days: 3 })));
  await call('POST', '/leaves/undo', { application_id: hol });
  refused('nor by a normal edit once it is pending', await edit(hol, 'DEC 7-9', 3), /not 3\./);
  fs.rmSync(tmp, { recursive: true });

  // ---------- the original messages come first ----------
  await q('SAVEPOINT locks');
  await q("DELETE FROM yearly_action_logs WHERE action_type = 'ROLLOVER'");
  const now = new Date();
  await q('UPDATE employees SET created_at = ? WHERE id = ?', [`${now.getFullYear() - 1}-06-01`, E]);
  refused('rollover pending: filing a duplicate gives the original message', await file('JAN 18', 1), /^Rollover Required: Filing a leave/);
  refused('rollover pending: editing gives the original message', await edit(hol, 'JAN 18', 1), /^Rollover Required: Editing a leave/);
  await q('INSERT INTO accrual_logs (month, year) VALUES (?, ?)', [now.getMonth() + 1, now.getFullYear()]);
  refused('closed month: filing a duplicate gives the original message', await file('JAN 18', 1), /^Filing Locked/);
  refused('closed month: editing gives the original message', await edit(hol, 'JAN 18', 1), /^Edit Locked/);
  await q('ROLLBACK TO SAVEPOINT locks');
  refused('not a real day in Date From', await edit(hol, 'JAN 18', 1, { date_from: '2027-02-30' }), /real calendar days/);

  // ---------- preview for the form ----------
  const preview = async (body) => (await call('POST', '/leaves/day-check', body)).data;
  let v = await preview({ employee_id: other.id, leave_type: 'Vacation Leave', inclusive_dates: 'DEC 23-25' });
  check('preview: 2 days, Christmas left out, no problem', v.correct_days === 2 && v.holidays[0]?.name === 'Christmas Day' && v.problem === null, v);
  v = await preview({ employee_id: other.id, leave_type: 'Sick Leave', inclusive_dates: 'JAN 11' });
  check('preview: the conflict is named', /already has/.test(v.problem) && v.conflicts.length === 1, v);
  v = await preview({ application_id: hol, leave_type: 'Vacation Leave', inclusive_dates: 'DEC 7-9' });
  check('preview in Edit: not compared with itself', v.problem === null && v.correct_days === 2, v);
  check('preview: login required, unknown leave -> 404', (await call('POST', '/leaves/day-check', {}, null)).status === 401 && (await call('POST', '/leaves/day-check', { application_id: 99999999 })).status === 404);
});
