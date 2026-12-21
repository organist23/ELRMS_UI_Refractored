// Rules about the days of a leave, shared by routes/leaveGuard.js and routes/leaveCancel.js. READ-ONLY.
const db = require('../db');
const { isClosedSql, assertMonthOpen } = require('./closedMonth');
const { getRolloverStatus, rolloverRequiredMessage } = require('./rolloverGuard');
const { holidayMap } = require('./holidays');
const { coveredDays, yearIsUnclear, splitLeaveDays } = require('./leaveDates');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const showDay = (d) => `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}, ${d.slice(0, 4)}`;
const showDays = (days) => days.slice(0, 5).map(showDay).join('; ') + (days.length > 5 ? `; and ${days.length - 5} more` : '');
const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;
const sameDays = (a, b) => !!a && !!b && a.length === b.length && a.every((d, i) => d === b[i]);

const UNREADABLE = 'Please check the dates. Type the month first, then the days. Example: DEC 14-16 or DEC 30 - JAN 2.';
const NO_YEAR = 'Which year is this leave? Add the year, for example JUL 20-22, 2027.';

// The days a leave really uses. Sundays are normally not leave days, but dates typed by hand are counted as
// typed: when the saved number is higher than the Monday-Saturday count, its Sundays were counted as well.
function usedDays(days, leaveType, holidays, numDays) {
    const split = splitLeaveDays(days, leaveType, holidays);
    const sundaysCounted = Number(numDays) > split.charged.length + split.holidays.length;
    return sundaysCounted ? days.filter(d => !split.holidays.some(h => h.date === d)) : split.charged;
}

// How much of a day a leave takes: a half-day leave takes 0.5 of its only day. In a longer leave it is not known
// which day is the half one, so every day counts as whole.
const partOfDay = (used, numDays) => (used.length === 1 && Number(numDays) > 0 && Number(numDays) < 1 ? Number(numDays) : 1);

// What the server thinks of the dates of a leave.
//   stored  : the leave being edited or approved (null when filing)
//   compare : look for duplicates even when the days are the same as the stored ones (used by Approve)
// Returns { correct_days, covered_days, holidays, conflicts, unreadable, error, can_confirm }.
//   can_confirm: the only problem is a leave from a closed month, which cannot be edited any more. The admin
//   may go on after confirming that its days were given back (Manual Balance Adjustment).
async function examine(employeeId, details, stored, { compare = false } = {}) {
    const result = { correct_days: null, covered_days: null, holidays: [], conflicts: [], unreadable: [], error: null, can_confirm: false };
    const leave = { ...details, applied_at: stored ? stored.applied_at : new Date() };
    const days = coveredDays(leave);
    if (!days) return { ...result, error: UNREADABLE };
    const unchanged = !!stored && sameDays(days, coveredDays(stored));
    if (!unchanged && yearIsUnclear(leave)) return { ...result, error: NO_YEAR };

    const [rows] = await db.execute(
        `SELECT l.id, l.leave_type, l.status, l.date_from, l.date_to, l.inclusive_dates, l.num_days, l.applied_at,
                ${isClosedSql('l.applied_at')} AS is_closed
         FROM leave_applications l
         WHERE l.employee_id = ? AND l.id <> ? AND l.status IN ('Pending Approval', 'Approved') ORDER BY l.id`,
        [employeeId, stored ? stored.id : 0]
    );
    const others = rows.map(row => ({ row, days: coveredDays(row) }));
    result.unreadable = others.filter(o => !o.days)
        .map(({ row }) => ({ id: row.id, leave_type: row.leave_type, status: row.status, inclusive_dates: row.inclusive_dates }));
    const readable = others.filter(o => o.days);
    const holidays = await holidayMap([...days, ...readable.flatMap(o => o.days)]);
    const mine = splitLeaveDays(days, details.leave_type, holidays);
    Object.assign(result, { covered_days: days.length, correct_days: mine.charged.length, holidays: mine.holidays });

    if (mine.charged.length === 0 && mine.holidays.length > 0) {
        result.error = `No need to file a leave. ${mine.holidays.map(h => `${showDay(h.date)} is a holiday (${h.name})`).join('; ')}.`;
        return result;
    }

    // An edit that keeps the same days is not compared again, so an older duplicate can still be corrected
    // (its reason or leave type, for example).
    if (unchanged && !compare) return result;

    // The form sends typed = true instead of a number: dates typed by hand are counted as typed
    const numDays = details.num_days ?? (details.typed && !mine.holidays.length ? days.length : mine.charged.length);
    const wanted = usedDays(days, details.leave_type, holidays, numDays);
    const taken = new Map(wanted.map(d => [d, partOfDay(wanted, numDays)])); // day -> total of all leaves on it
    const used = readable.map(o => usedDays(o.days, o.row.leave_type, holidays, o.row.num_days));
    readable.forEach(({ row }, i) => used[i].forEach(d => {
        if (taken.has(d)) taken.set(d, taken.get(d) + partOfDay(used[i], row.num_days));
    }));
    for (const [i, { row }] of readable.entries()) {
        const shared = used[i].filter(d => taken.get(d) > 1.0001); // two half days fit in one day
        if (shared.length) {
            result.conflicts.push({ id: row.id, leave_type: row.leave_type, status: row.status, inclusive_dates: row.inclusive_dates, is_closed: Number(row.is_closed) === 1, days: shared });
        }
    }
    if (result.conflicts.length) {
        const name = (c) => `${c.leave_type} (${c.inclusive_dates || 'no dates'}, ${c.status})`;
        const [first] = result.conflicts;
        const list = result.conflicts.length === 1
            ? `a leave on ${showDays(first.days)}: ${name(first)}`
            : `leaves on these dates: ${result.conflicts.map(c => `${name(c)} on ${showDays(c.days)}`).join(' and ')}`;
        result.can_confirm = result.conflicts.every(c => c.is_closed);
        let advice = compare ? 'Edit or reject one of the leaves first.' : 'Choose other dates, or edit that leave.';
        if (result.can_confirm) advice = 'That leave can no longer be edited because its month is closed. Continue only if you already returned its days using Manual Balance Adjustment.';
        result.error = `This employee already has ${list}. ${advice}`;
    }
    return result;
}

const holidaysCounted = (r, numDays) => `${r.holidays.map(h => `${showDay(h.date)} is a holiday (${h.name})`).join('; ')}. This leave should be ${plural(r.correct_days)}, not ${Number(numDays)}.`;

// Locked: the month is closed (month of filing), or the yearly rollover is pending. The original handlers
// check this with the same helpers. Returns the reason, or null.
async function monthLock(date, action) {
    try {
        await assertMonthOpen(db, date, action, 'leave application');
        return null;
    } catch (lock) {
        return lock.message;
    }
}
async function monthOrRolloverLock(date, action) {
    const closed = await monthLock(date, action);
    if (closed) return closed;
    const rollover = await getRolloverStatus(db);
    return rollover.pending ? rolloverRequiredMessage(`${action} a leave`, rollover.prevYear) : null;
}

// One save at a time per employee, held until the request has been answered. Without it, a double click or a
// second window could pass the check twice before the first leave is stored.
const queues = new Map(); // employee -> promise of the last save in line
async function holdEmployee(employeeId, res) {
    const key = String(employeeId).trim().toUpperCase();
    const previous = queues.get(key);
    let release;
    const mine = new Promise(resolve => { release = resolve; });
    queues.set(key, mine);
    // every answer goes through res.end, also when the browser has already gone
    const end = res.end;
    res.end = function (...args) {
        res.end = end;
        if (queues.get(key) === mine) queues.delete(key);
        release();
        return end.apply(this, args);
    };
    await previous;
}

async function findApplication(id) {
    const [rows] = await db.execute('SELECT * FROM leave_applications WHERE id = ?', [id ?? null]);
    return rows[0] || null;
}

module.exports = { examine, holidaysCounted, showDays, monthLock, monthOrRolloverLock, holdEmployee, findApplication };
