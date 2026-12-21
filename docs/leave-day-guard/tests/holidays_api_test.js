// API E2E: date reader, holiday detection, /api/holidays. usage: node holidays_api_test.js
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { run, check, root, serverDir } = require('./harness');
const { parseInclusiveDates, coveredDays, splitLeaveDays } = require(path.join(serverDir, 'helpers/leaveDates'));
const { automaticHolidays } = require(path.join(serverDir, 'helpers/holidays'));

const read = (text, o = {}) => parseInclusiveDates(text, { appliedAt: '2026-12-21', ...o });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

run(async ({ call, q }) => {
  // ---------- date reader ----------
  for (const [text, want, o] of [
    ['DEC 23-25', ['2026-12-23', '2026-12-24', '2026-12-25']],
    ['DECEMBER 18, 28-29', ['2026-12-18', '2026-12-28', '2026-12-29']],
    ['AUG 3-4, SEPTEMBER 1', ['2026-08-03', '2026-08-04', '2026-09-01']],
    ['DEC 30 - JAN 2', ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']],
    ['Dec 30, 2026 - Jan 1, 2027', ['2026-12-30', '2026-12-31', '2027-01-01']],
    ['Dec 21-22, 2026', ['2026-12-21', '2026-12-22']],
    ['DEC 29, JAN 4, 2027', ['2026-12-29', '2027-01-04']],
    ['JANUARY 30-2', ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02'], { appliedAt: '2026-01-29' }],
    ['DEC 23 to 24', ['2026-12-23', '2026-12-24']],
    ['DEC 23\u201324', ['2026-12-23', '2026-12-24']],
    ['JANUARY 5', ['2027-01-05']],
    ['JULY 1', ['2026-07-01'], { dateFrom: '2026-01-05', dateTo: '2026-07-01' }],
    ['14-16', null], ['FEB 30', null], ['x', null], ['', null], ['DEC 5 - 2026', null],
    ['DEC 14-16 (3 DAYS)', ['2026-12-14', '2026-12-15', '2026-12-16']], ['DEC 14 (half day)', ['2026-12-14']], ['DCEMBER 14', ['2026-12-14']],
    ['JUL 20, 2027', ['2027-07-20']], ['MON, DEC 14 AND 15', ['2026-12-14', '2026-12-15']], ['DEC 28, 31, JAN 4', ['2026-12-28', '2026-12-31', '2027-01-04']],
    ['DEC 14-16 DAYS', null], ['DEC 14 MORNING', null], ['DEC 14.5', null], ['DEC 145', null], ['DEC 14 8:00', null],
  ]) check(`reads "${text}"`, same(read(text, o), want), read(text, o));
  check('unreadable text falls back to Date From / Date To', same(coveredDays({ inclusive_dates: 'x', date_from: '2026-12-21', date_to: '2026-12-22' }), ['2026-12-21', '2026-12-22']));

  // Same answer as the dashboard on every stored leave, and as the stored number of days
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  const copy = (from, to) => fs.writeFileSync(path.join(tmp, to), fs.readFileSync(path.join(root, 'client/src', from), 'utf8').replace(/from '[./]*(?:utils\/)?(\w+)'/g, "from './$1.mjs'"));
  for (const f of ['leaveDays', 'dateInput', 'leaveDateText']) copy(`utils/${f}.js`, `${f}.mjs`);
  copy('components/dashboard/leaveCalendar.js', 'cal.mjs');
  const cal = await import(pathToFileURL(path.join(tmp, 'cal.mjs')).href);
  const web = await import(pathToFileURL(path.join(tmp, 'leaveDateText.mjs')).href);
  const texts = ['DEC 23-25', 'DEC 30 - JAN 2', 'JUL 20-22, 2027', 'DEC 14-16 (3 DAYS)', 'DCEMBER 14', '14-16', 'DEC 14 MORNING', 'JANUARY 30-2', 'DEC 29, JAN 4, 2027'];
  check('the dashboard and the server read the same days', texts.every(t => same(coveredDays({ inclusive_dates: t, applied_at: new Date(2026, 11, 21) }), web.coveredDays({ inclusive_dates: t, applied_at: '2026-12-21T04:00:00.000Z' }))));
  const rows = await q("SELECT * FROM leave_applications WHERE status <> 'Rejected'");
  const diff = rows.filter(r => { const d = coveredDays(r); return !same(d ? splitLeaveDays(d, r.leave_type, new Map()).charged : [], cal.leaveDaysOf(r).days); });
  check(`same days as the dashboard on all ${rows.length} stored leaves`, rows.length > 0 && diff.length === 0, diff.map(r => [r.id, r.inclusive_dates]));
  const miscount = rows.filter(r => { const d = coveredDays(r); return d && splitLeaveDays(d, r.leave_type, new Map()).charged.length !== Number(r.num_days); });
  check('before holidays, the count equals the stored num_days on every readable leave', miscount.length === 0, miscount.map(r => r.id));
  const app = (inclusive_dates, leave_type = 'Vacation Leave') => ({ employee_id: 1, status: 'Approved', leave_type, inclusive_dates, applied_at: '2026-12-21T04:00:00.000Z' });
  const hol = new Set(['2026-12-25']);
  const day = (a, d, h) => cal.summarizePeriod(cal.buildLeaveIndex([a], new Map(), h), 'day', d).people[0];
  check('dashboard: DEC 23-25 is not on leave on Christmas, Maternity Leave is', !day(app('DEC 23-25'), new Date(2026, 11, 25), hol) && !!day(app('DEC 23-25', 'Maternity Leave'), new Date(2026, 11, 25), hol));
  check('dashboard: a leave ending Dec 24 is back on Dec 26, not on Christmas', day(app('DEC 23-24'), new Date(2026, 11, 24), hol).backISO === '2026-12-26' && day(app('DEC 23-24'), new Date(2026, 11, 24), new Set()).backISO === '2026-12-25');
  check('dashboard: the leave goes on after the holiday (DEC 23-26 is back on Dec 28)', day(app('DEC 23-26'), new Date(2026, 11, 24), hol).backISO === '2026-12-28');
  fs.rmSync(tmp, { recursive: true });

  // ---------- detection ----------
  const on = (y, name) => automaticHolidays(y).find(h => h.name === name)?.date;
  for (const [y, thu, fri, heroes] of [
    [2024, '2024-03-28', '2024-03-29', '2024-08-26'], [2025, '2025-04-17', '2025-04-18', '2025-08-25'],
    [2026, '2026-04-02', '2026-04-03', '2026-08-31'], [2027, '2027-03-25', '2027-03-26', '2027-08-30'],
  ]) check(`${y}: Maundy Thursday, Good Friday, National Heroes Day`, on(y, 'Maundy Thursday') === thu && on(y, 'Good Friday') === fri && on(y, 'National Heroes Day') === heroes, automaticHolidays(y));
  let bad = 0;
  for (let y = 2000; y <= 2100; y++) {
    const l = automaticHolidays(y);
    const wd = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
    if (l.length !== 14 || new Set(l.map(h => h.date)).size < 13 || wd(on(y, 'Maundy Thursday')) !== 4 || wd(on(y, 'Good Friday')) !== 5 || wd(on(y, 'National Heroes Day')) !== 1) bad++;
  }
  check('2000-2100: 14 automatic holidays each year, on the right weekdays', bad === 0, bad);

  // ---------- counting ----------
  const xmas = new Map([['2026-12-25', 'Christmas Day'], ['2026-12-27', 'Sunday holiday']]);
  const days = read('DEC 23-28');
  check('Dec 25 left out, Sunday Dec 27 is only a Sunday', same(splitLeaveDays(days, 'Force Leave', xmas), { charged: ['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-28'], holidays: [{ date: '2026-12-25', name: 'Christmas Day' }] }));
  check('Maternity Leave counts all calendar days', splitLeaveDays(days, 'Maternity Leave', xmas).charged.length === 6);

  // ---------- API ----------
  for (const [m, u] of [['GET', '/holidays'], ['GET', '/holidays/affected?date=2026-12-25'], ['POST', '/holidays'], ['PUT', '/holidays/automatic'], ['DELETE', '/holidays/1']]) {
    check(`login required: ${m} ${u}`, (await call(m, u, m === 'GET' ? undefined : {}, null)).status === 401);
  }
  const core = async () => JSON.stringify([await q('SELECT * FROM leave_balances ORDER BY employee_id'), await q('SELECT * FROM leave_applications ORDER BY id'), await q('SELECT COUNT(*) n, MAX(id) m FROM ledger')]);
  const coreBefore = await core();
  await q('DELETE FROM holidays'); // rolled back; the test starts from the automatic list
  const list = async (y = 2026) => (await call('GET', `/holidays?year=${y}`)).data.holidays;
  check('lists 14 automatic holidays, all on', (await list()).length === 14 && (await list()).every(h => h.active && h.source === 'AUTO'));
  let r = await call('POST', '/holidays', { date: '2026-12-24', name: ' Christmas Eve ' });
  const eve = (await list()).find(h => h.date === '2026-12-24');
  check('add: Dec 24 is listed, name trimmed', r.status === 200 && eve?.name === 'Christmas Eve' && eve.source === 'ADDED' && eve.active, { r, eve });
  check('add: who added it is kept', (await q('SELECT created_by FROM holidays WHERE id = ?', [eve.id]))[0].created_by === 'admin');
  for (const [name, b, re] of [
    ['same date twice', { date: '2026-12-24', name: 'Again' }, /already a holiday/], ['an automatic date', { date: '2026-12-25', name: 'Xmas' }, /already an automatic/],
    ['no such day', { date: '2026-02-30', name: 'X' }, /valid date/], ['no name', { date: '2026-12-26', name: '  ' }, /name/], ['year out of range', { date: '1999-01-05', name: 'X' }, /valid date/],
    ['name too long', { date: '2026-12-26', name: 'x'.repeat(101) }, /100/],
  ]) { r = await call('POST', '/holidays', b); check(`add refused: ${name}`, r.status === 400 && re.test(r.data.error), r); }

  const affected = async (d) => (await call('GET', `/holidays/affected?date=${d}`)).data.leaves;
  const xm = await affected('2026-12-25');
  const l993 = xm.find(l => l.id === 993);
  check('affected: #993 (DEC 23-25, 3 days) should be 1 day with Dec 24 and 25 as holidays', l993?.num_days === 3 && l993.correct_days === 1 && l993.is_closed === false, xm);
  r = await call('DELETE', `/holidays/${eve.id}`);
  check('remove: Dec 24 is gone, #993 should be 2 days', r.status === 200 && !(await list()).some(h => h.date === '2026-12-24') && (await affected('2026-12-25')).find(l => l.id === 993)?.correct_days === 2);
  check('remove twice -> 404', (await call('DELETE', `/holidays/${eve.id}`)).status === 404);
  r = await call('PUT', '/holidays/automatic', { date: '2026-12-25', active: false });
  check('turn off: Dec 25 off in 2026 only', r.status === 200 && (await list()).find(h => h.date === '2026-12-25').active === false && (await list(2027)).find(h => h.date === '2027-12-25').active === true);
  check('turned off: #993 no longer listed', !(await affected('2026-12-25')).some(l => l.id === 993));
  check('an OFF entry cannot be removed as if it was added', (await call('DELETE', `/holidays/${(await q("SELECT id FROM holidays WHERE kind='OFF'"))[0].id}`)).status === 404);
  await call('PUT', '/holidays/automatic', { date: '2026-12-25', active: false });
  r = await call('PUT', '/holidays/automatic', { date: '2026-12-25', active: true });
  check('turn off twice, then on: back to the start', r.status === 200 && (await list()).every(h => h.active) && (await q('SELECT COUNT(*) n FROM holidays'))[0].n === 0);
  check('turn off a date that is not automatic -> 404', (await call('PUT', '/holidays/automatic', { date: '2026-12-22', active: false })).status === 404);
  check('bad year / bad date -> 400', (await call('GET', '/holidays?year=abc')).status === 400 && (await call('GET', '/holidays/affected?date=x')).status === 400);
  check('CORE: balances, leaves and ledger unchanged by every holiday action', coreBefore === await core());
});
