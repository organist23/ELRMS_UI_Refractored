// API E2E for the 11 code-review findings (docs/leave-day-guard/REVIEW-FIXES.md). usage: node review_api_test.js
const { run, check, sleep } = require('./harness');
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

run(async ({ call, q }) => {
  await q('DELETE FROM holidays'); // rolled back
  const [{ id: E }] = await q(`SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id
    WHERE e.is_active = 1 AND b.vacation_leave >= 15 AND b.sick_leave >= 4 AND b.force_leave = 5 ORDER BY e.id LIMIT 1`);
  await q('DELETE FROM leave_applications WHERE employee_id = ?', [E]); // rolled back; a clean calendar
  const bal = async () => { const b = (await q('SELECT * FROM leave_balances WHERE employee_id = ?', [E]))[0]; delete b.last_updated; return b; };
  const row = async (id) => (await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0];
  const file = (inclusive_dates, num_days, o = {}) => call('POST', '/leaves/apply', { employee_id: E, leave_type: 'Vacation Leave', date_from: '', date_to: '', reason: 't', inclusive_dates, num_days, ...o });
  // stored directly, as leaves from before this feature
  const old = async (inclusive_dates, num_days, o = {}) => (await q('INSERT INTO leave_applications SET ?', [{ employee_id: E, leave_type: 'Vacation Leave', reason: 'old', status: 'Pending Approval', inclusive_dates, num_days, ...o }])).insertId;
  const approve = (id, o = {}) => call('POST', '/leaves/approve', { application_id: id, ...o });
  const undo = (id) => call('POST', '/leaves/undo', { application_id: id });
  const refused = (name, r, re) => check(name, r.status === 400 && re.test(r.data?.error), r);
  const accepted = (name, r) => check(name, r.status === 200, r);
  const clear = () => q('DELETE FROM leave_applications WHERE employee_id = ?', [E]);
  const preview = async (b) => (await call('POST', '/leaves/day-check', { employee_id: E, leave_type: 'Vacation Leave', ...b })).data;

  // ---------- 1. Approve ----------
  accepted('1. file JAN 11-13 as 3 days', await file('JAN 11-13', 3));
  const [p] = await q('SELECT id FROM leave_applications WHERE employee_id = ?', [E]);
  await call('POST', '/holidays', { date: '2027-01-12', name: 'Proclaimed day' });
  let b0 = await bal();
  refused('1. a holiday added later: Approve is refused', await approve(p.id, { manual: true }), /Proclaimed day.*2 days of leave, not 3 days\. Use Edit to count the days again/);
  refused('1. also without the manual mark', await approve(p.id), /Proclaimed day/);
  check('1. nothing was changed', (await row(p.id)).status === 'Pending Approval' && JSON.stringify(b0) === JSON.stringify(await bal()));
  accepted('1. after counting again (Edit)', await call('PUT', `/leaves/${p.id}/details`, { leave_type: 'Vacation Leave', date_from: null, date_to: null, inclusive_dates: 'JAN 11-13', num_days: 2, reason: 't', edit_context: 'Pending Approval' }));
  accepted('1. Approve works: 2 days', await approve(p.id, { manual: true }));
  check('1. VL -2', near(b0.vacation_leave - (await bal()).vacation_leave, 2));
  const d1 = await old('JAN 18-19', 2); const d2 = await old('JAN 19', 1);
  refused('1. two old overlapping pending leaves: neither can be approved', await approve(d1, { manual: true }), /Duplicate leave.*Edit or reject one of them first/);
  accepted('1. after rejecting one', await call('POST', '/leaves/reject', { application_id: d2 }));
  accepted('1. the other is approved', await approve(d1, { manual: true }));
  refused('1. dates that cannot be read', await approve(await old('14-16', 3), { manual: true }), /include the month.*Use Edit/);
  // approved before, then undone
  const e1 = await old('JAN 19', 1, { with_pay: 1 });
  accepted('1. an old duplicate that was approved before can be approved again', await approve(e1, { manual: true }));
  const e2 = await old('JAN 12-14', 3, { with_pay: 3 });
  refused('1. approved before, but counts a holiday: refused by hand', await approve(e2, { manual: true }), /2 days of leave, not 3/);
  accepted('1. the edit steps (no manual mark) can always put it back', await approve(e2));
  await clear();

  // ---------- 2. a leave with only holidays ----------
  const xmas = await old('DEC 25', 1, { leave_type: 'Force Leave', with_pay: 1, status: 'Approved' });
  await q('UPDATE leave_balances SET force_leave = force_leave - 1, vacation_leave = vacation_leave - 1 WHERE employee_id = ?', [E]);
  b0 = await bal();
  accepted('2. check before Undo', await call('POST', `/leaves/${xmas}/cancel/check`));
  refused('2. an approved leave is not cancelled without Undo', await call('POST', `/leaves/${xmas}/cancel`), /Only pending/);
  await undo(xmas);
  const ledger = (await q('SELECT MAX(id) m FROM ledger'))[0].m;
  const b1 = await bal();
  accepted('2. cancel', await call('POST', `/leaves/${xmas}/cancel`, { edit_context: 'Approved' }));
  check('2. Force Leave +1 and VL +1 from Undo, and Cancel moves nothing to VL', near(b1.force_leave - b0.force_leave, 1) && near(b1.vacation_leave - b0.vacation_leave, 1) && JSON.stringify(b1) === JSON.stringify(await bal()) && (await q('SELECT MAX(id) m FROM ledger'))[0].m === ledger);
  const [log] = await q("SELECT * FROM correction_log WHERE record_type = 'LEAVE' AND record_id = ? ORDER BY id DESC LIMIT 1", [xmas]);
  check('2. status Rejected, kept in the correction history', (await row(xmas)).status === 'Rejected' && /Cancelled/.test(log.note) && JSON.parse(log.before_data).status === 'Approved' && JSON.parse(log.after_data).status === 'Rejected' && log.changed_by === 'admin', log);
  const work = await old('JAN 20', 1);
  refused('2. a leave with leave days cannot be cancelled', await call('POST', `/leaves/${work}/cancel`), /has leave days/);
  accepted('2. a Sunday-only leave can', await call('POST', `/leaves/${await old('JAN 24', 1)}/cancel`));
  check('2. login required, unknown leave -> 404', (await call('POST', `/leaves/${work}/cancel`, {}, null)).status === 401 && (await call('POST', '/leaves/99999999/cancel')).status === 404);
  refused('2. Approve explains it', await approve(await old('DEC 25', 1), { manual: true }), /No leave is needed.*Cancel This Leave/);
  await clear();

  // ---------- 3. half day ----------
  const half = await old('JAN 14', 0.5, { with_pay: 0.5 });
  accepted('3. the reason of a half day is saved with 0.5', await call('PUT', `/leaves/${half}/details`, { leave_type: 'Vacation Leave', date_from: null, date_to: null, inclusive_dates: 'JAN 14', num_days: 0.5, reason: 'new', edit_context: 'Pending Approval' }));
  accepted('3. and approved', await approve(half, { manual: true }));
  check('3. still 0.5', near((await row(half)).num_days, 0.5) && near((await row(half)).with_pay, 0.5));
  await clear();

  // ---------- 4. typed Sundays ----------
  accepted('4. a typed Sunday (JAN 24) is counted as typed, as before', await file('JAN 24', 1));
  refused('4. the same Sunday again', await file('JAN 24', 1), /Duplicate leave.*Jan 24, 2027/);
  check('4. the form sees it as well', /Duplicate leave/.test((await preview({ inclusive_dates: 'JAN 24', typed: true })).problem));
  accepted('4. a range from the date pickers over that Sunday is not a duplicate', await file('JAN 23-25', 2));
  await clear();

  // ---------- 5. year ----------
  const m = new Date().getMonth(); // filing month
  const far = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][(m + 6) % 12];
  const y = new Date().getFullYear();
  refused('5. six months away without a year: asked for', await file(`${far} 14`, 1), /which year/);
  accepted('5. with the year typed', await file(`${far} 14, ${y + 1}`, 1));
  refused('5. the same day with Date From is the same leave', await file(`${far} 14`, 1, { date_from: `${y + 1}-${String((m + 6) % 12 + 1).padStart(2, '0')}-14`, date_to: `${y + 1}-${String((m + 6) % 12 + 1).padStart(2, '0')}-14` }), /Duplicate leave/);
  check('5. the count ignores the typed year', (await preview({ inclusive_dates: `${far} 20-21, ${y + 1}`, typed: true })).covered_days === 2);
  await clear();

  // ---------- 6 and 7. Check leaves ----------
  const affected = async (d) => (await call('GET', `/holidays/affected?date=${d}`)).data;
  const unread = await old('14-16', 3);
  let a = await affected('2027-01-12');
  check('6. a leave that cannot be read is reported', a.unreadable.some(l => l.id === unread) && !a.leaves.some(l => l.id === unread), a);
  check('6. the form says which leave was not compared', (await preview({ inclusive_dates: 'JAN 15' })).unreadable.some(l => l.id === unread));
  await clear();
  const h = await old('JAN 14', 0.5); const sun = await old('JAN 16-18', 3); const three = await old('JAN 13-15', 3); const short = await old('JAN 27-29', 2);
  await call('POST', '/holidays', { date: '2027-01-14', name: 'Fiesta' });
  a = await affected('2027-01-14');
  check('7. while it is a holiday: the half day and the 3-day leave are listed', a.leaves.some(l => l.id === h && l.correct_days === 0) && a.leaves.some(l => l.id === three && l.correct_days === 2), a.leaves);
  await call('DELETE', `/holidays/${(await q("SELECT id FROM holidays WHERE name = 'Fiesta'"))[0].id}`);
  a = await affected('2027-01-14');
  check('7. after removing it: neither is listed', !a.leaves.some(l => [h, three].includes(l.id)), a.leaves);
  check('7. a typed Sunday is not a holiday problem', !(await affected('2027-01-18')).leaves.some(l => l.id === sun));
  check('7. a leave that is one day short is listed', (await affected('2027-01-28')).leaves.some(l => l.id === short && l.correct_days === 3));
  await clear();

  // ---------- 9. closed month ----------
  const closed = await old('DEC 22', 1, { status: 'Approved', with_pay: 1, applied_at: new Date(2026, 10, 10) }); // filed in November, closed
  let r = await file('DEC 22', 1, { leave_type: 'Sick Leave' });
  refused('9. refused at first, and says it cannot be edited', r, /filed in a closed month and cannot be edited/);
  check('9. it may be confirmed', r.data.can_confirm === true && (await preview({ inclusive_dates: 'DEC 22' })).can_confirm === true, r);
  accepted('9. after confirming it is filed', await file('DEC 22', 1, { leave_type: 'Sick Leave', confirm_closed: true }));
  await sleep(300);
  const note = (await q("SELECT note, changed_by FROM correction_log WHERE record_type = 'LEAVE' AND record_id = ?", [closed]))[0];
  check('9. who confirmed it is kept with the closed leave', /Another leave was filed on Dec 22, 2026.*already given back/.test(note?.note) && note.changed_by === 'admin', note);
  check('9. the closed leave itself is unchanged', (await row(closed)).status === 'Approved');
  refused('9. an open leave can never be confirmed away', await file('DEC 22', 1, { confirm_closed: true }), /Duplicate leave.*Sick Leave/);
  const sick = (await q("SELECT id FROM leave_applications WHERE employee_id = ? AND leave_type = 'Sick Leave'", [E]))[0].id;
  r = await approve(sick, { manual: true });
  check('9. Approve asks again', r.status === 400 && r.data.can_confirm === true, r);
  accepted('9. and goes on after confirming', await approve(sick, { manual: true, confirm_closed: true }));
  await clear();

  // ---------- 11. notes in the text ----------
  await old('DEC 3', 1);
  accepted('11. "(3 DAYS)" is not Dec 3', await file('DEC 14-16 (3 DAYS)', 3));
  check('11. it is 3 days', (await preview({ employee_id: 'none', inclusive_dates: 'DEC 14-16 (3 DAYS)', typed: true })).covered_days === 3);
  refused('11. a word that is not understood is not guessed', await file('DEC 17 MORNING', 1), /type only dates/);
});
