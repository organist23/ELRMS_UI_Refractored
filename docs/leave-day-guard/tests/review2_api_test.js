// API E2E for the 8 findings of the second code review (docs/leave-day-guard/REVIEW-FIXES.md).
// usage: node review2_api_test.js
const { pathToFileURL } = require('url');
const path = require('path');
const { run, check } = require('./harness');
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

run(async ({ call, q }) => {
  await q('DELETE FROM holidays'); // rolled back
  const [{ id: E }] = await q(`SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id
    WHERE e.is_active = 1 AND b.vacation_leave >= 15 AND b.sick_leave >= 4 AND b.force_leave = 5 ORDER BY e.id LIMIT 1`);
  const clear = () => q('DELETE FROM leave_applications WHERE employee_id = ?', [E]); // rolled back
  await clear();
  const row = async (id) => (await q('SELECT * FROM leave_applications WHERE id = ?', [id]))[0];
  const old = async (inclusive_dates, num_days, o = {}) => (await q('INSERT INTO leave_applications SET ?', [{ employee_id: E, leave_type: 'Vacation Leave', reason: 'old', status: 'Pending Approval', inclusive_dates, num_days, ...o }])).insertId;
  const file = (inclusive_dates, num_days, o = {}) => call('POST', '/leaves/apply', { employee_id: E, leave_type: 'Vacation Leave', date_from: '', date_to: '', reason: 't', inclusive_dates, num_days, ...o });
  const save = (id, inclusive_dates, num_days, o = {}) => call('PUT', `/leaves/${id}/details`, { leave_type: 'Vacation Leave', date_from: null, date_to: null, inclusive_dates, num_days, reason: 'new', edit_context: 'Pending Approval', ...o });
  const approve = (id) => call('POST', '/leaves/approve', { application_id: id, manual: true });
  const preview = async (inclusive_dates, o = {}) => (await call('POST', '/leaves/day-check', { employee_id: E, leave_type: 'Vacation Leave', inclusive_dates, typed: true, ...o })).data;
  const refused = (name, r, re) => check(name, r.status === 400 && re.test(r.data?.error), r);
  const accepted = (name, r) => check(name, r.status === 200, r);

  // 3. typed Sundays on edit (the count itself is chosen by the form: see review2_ui_test.js)
  const week = await old('JAN 11-17', 7);
  accepted('3. a new reason keeps 7 days with the typed Sunday', await save(week, 'JAN 11-17', 7));
  const sunday = await old('JAN 24', 1);
  accepted('3. a Sunday filed as 1 day can be edited', await save(sunday, 'JAN 24', 1));
  check('3. both keep their days', near((await row(week)).num_days, 7) && near((await row(sunday)).num_days, 1));
  await clear();

  // 4. half days
  const h1 = await old('JAN 14', 0.5); const h2 = await old('JAN 14', 0.5, { leave_type: 'Sick Leave' });
  accepted('4. first half day approved', await approve(h1));
  accepted('4. second half day on the same date approved', await approve(h2));
  refused('4. a third half day is a duplicate', await file('JAN 14', 0.5), /Duplicate leave.*Vacation Leave.*and Sick Leave/);
  refused('4. a full day is a duplicate', await file('JAN 14', 1), /Duplicate leave/);
  await clear();
  await old('JAN 14', 1);
  refused('4. a half day on a full day is a duplicate', await file('JAN 14', 0.5), /Duplicate leave/);
  await clear();
  await old('JAN 13-14', 1.5);
  refused('4. a longer leave with a half day counts whole days', await file('JAN 14', 0.5), /Duplicate leave/);
  await clear();

  // 5. backwards ranges
  refused('5. JAN 16-14 is refused', await file('JAN 16-14', 29), /could not be read/);
  refused('5. MAR 16 - FEB 14 without a year is refused', await file('MAR 16 - FEB 14', 300), /could not be read/);
  check('5. JAN 30-2 still runs into February: 4 days', (await preview('JAN 30-2')).covered_days === 4);
  check('5. DEC 28 - JAN 2 still works: 6 days', (await preview('DEC 28 - JAN 2')).covered_days === 6);

  // 7. days that go backwards
  refused('7. DEC 24-31, 1-2: the month is asked for', await file('DEC 24-31, 1-2', 9), /include the month/);
  refused('7. DEC 14-16 (3) is refused', await file('DEC 14-16 (3)', 4), /could not be read/);
  const ny = await preview('DEC 24-31, JAN 1-2');
  check("7. with the month: New Year's Day is found", ny.covered_days === 10 && ny.holidays.some(h => h.date === '2027-01-01'), ny);
  check('7. a list in order is read as before', (await preview('DEC 14, 16-17, 21')).covered_days === 4);

  // 8. an unclear year in a later month. Filed in month m, so m + 6 is six months away.
  const names = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const now = new Date(); const y = now.getFullYear(); const m = now.getMonth();
  const here = names[m]; const far = names[(m + 6) % 12]; const farYear = m + 6 > 11 ? y + 1 : y;
  const farDay = `${farYear}-${String((m + 6) % 12 + 1).padStart(2, '0')}-03`;
  refused('8. the far month is second: the year is asked for', await file(`${here} 14, ${far} 3`, 2), /which year/);
  check('8. with the year it is read', !/which year/.test((await preview(`${here} 14, ${y}, ${far} 3, ${farYear}`)).problem || ''));
  check('8. Date From and Date To make it clear as well', !/which year/.test((await preview(`${here} 14, ${far} 3`, { date_from: `${y}-${String(m + 1).padStart(2, '0')}-14`, date_to: farDay })).problem || ''));

  // 6. words and typing mistakes; the dashboard
  check('6. "AM" and "JANNUARY" are understood', (await preview('JAN 14 AM')).covered_days === 1 && (await preview('JAN 14 (P.M.)')).covered_days === 1 && (await preview('JANNUARY 14')).covered_days === 1);
  const readers = require('../../../server/helpers/leaveDates');
  const read = (t) => readers.coveredDays({ inclusive_dates: t, applied_at: '2026-06-10' });
  check('6. "JULLY 5" is July 5; "MAYBE 5" is not May', read('JULLY 5')?.[0] === '2026-07-05' && read('MAYBE 5') === null);
  refused('6. other words are still not guessed when filing', await file('JAN 14 MORNING', 1), /type only dates/);
  require('module').register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (/^\\./.test(s)) return n(s + '.js', c); throw e; } }`));
  const { daysToShow, coveredDays } = await import(pathToFileURL(path.resolve(__dirname, '../../../client/src/utils/leaveDateText.js')).href);
  const show = (t) => (daysToShow({ inclusive_dates: t, applied_at: '2026-06-10T08:00:00' }) || []).join();
  check('6. the dashboard still shows leaves with other words', show('JUNE 14 MORNING') === '2026-06-14' && show('JUNE 15-16 SICK') === '2026-06-15,2026-06-16' && show('JULLY 5') === '2026-07-05' && show('JUNE 15-16 (3 DAYS)') === '2026-06-15,2026-06-16', [show('JUNE 14 MORNING'), show('JUNE 15-16 SICK')]);
  const samples = ['DEC 24-31, 1-2', 'JUNE 16-14', 'JAN 30-2', 'DEC 14 AM', 'JULLY 5', 'DEC 14, JUL 3', 'DEC 14-16 (3)', 'JUNE 16 - MAY 14', 'MAYBE 5', 'DEC 14, 16-17, 21'];
  check('the server and the dashboard read the new cases the same way', samples.every(t => JSON.stringify(read(t)) === JSON.stringify(coveredDays({ inclusive_dates: t, applied_at: '2026-06-10T08:00:00' }))));
});
