const express = require('express');
const db = require('../db');
const { assertMonthOpen } = require('../helpers/closedMonth');
const { getRolloverStatus } = require('../helpers/rolloverGuard');
const { LEAVE_BALANCE_FIELD } = require('../helpers/leaveTypes');
const { holidayMap } = require('../helpers/holidays');
const { isRealDay, dayText, coveredDays, splitLeaveDays } = require('../helpers/leaveDates');

const router = express.Router();

// ============================================================
// LEAVE DAY GUARD (new - core logic untouched)
// Runs BEFORE the existing handlers of
//   POST /api/leaves/apply               (Encode)
//   POST /api/leaves/:id/details/check   (Edit of an approved leave, before anything is undone)
//   PUT  /api/leaves/:id/details         (Edit)
// and refuses a leave that
//   - shares a leave day with another pending or approved leave of the same employee (any leave type),
//   - counts a holiday as a leave day (Maternity Leave runs in calendar days, so it may),
//   - has dates that cannot be read, because neither rule could be checked.
// Everything else goes on with next() to the original handler, with the request unchanged. The guard only
// reads: it never changes the request, a leave, a balance or the ledger.
// ============================================================

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const showDay = (d) => `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}, ${d.slice(0, 4)}`;
const showDays = (days) => days.slice(0, 5).map(showDay).join('; ') + (days.length > 5 ? `; and ${days.length - 5} more` : '');
const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;
const sameDays = (a, b) => !!a && !!b && a.length === b.length && a.every((d, i) => d === b[i]);

const UNREADABLE = 'The inclusive dates could not be read, so holidays and duplicate leaves cannot be checked. Please include the month, for example "DEC 14-16".';

// What the server thinks of these dates. `stored` is the leave being edited (null when filing).
// Returns { days, correct_days, holidays, conflicts, error }; error is null when they are fine.
async function examine(employeeId, details, stored) {
    const days = coveredDays({ ...details, applied_at: stored ? stored.applied_at : new Date() });
    if (!days) return { days: null, correct_days: null, holidays: [], conflicts: [], error: UNREADABLE };

    const [rows] = await db.execute(
        `SELECT id, leave_type, status, date_from, date_to, inclusive_dates, applied_at
         FROM leave_applications
         WHERE employee_id = ? AND id <> ? AND status IN ('Pending Approval', 'Approved') ORDER BY id`,
        [employeeId, stored ? stored.id : 0]
    );
    const others = rows.map(row => ({ row, days: coveredDays(row) })).filter(o => o.days);
    const holidays = await holidayMap([...days, ...others.flatMap(o => o.days)]);
    const mine = splitLeaveDays(days, details.leave_type, holidays);
    const result = { days, correct_days: mine.charged.length, holidays: mine.holidays, conflicts: [], error: null };

    if (mine.charged.length === 0 && mine.holidays.length > 0) {
        result.error = `No leave is needed: ${mine.holidays.map(h => `${showDay(h.date)} is a holiday (${h.name})`).join('; ')}.`;
        return result;
    }

    // An edit that keeps the same days is not compared again, so an older duplicate can still be corrected
    // (its reason or leave type, for example).
    if (stored && sameDays(days, coveredDays(stored))) return result;

    const wanted = new Set(mine.charged);
    for (const { row, days: otherDays } of others) {
        const shared = splitLeaveDays(otherDays, row.leave_type, holidays).charged.filter(d => wanted.has(d));
        if (shared.length) {
            result.conflicts.push({ id: row.id, leave_type: row.leave_type, status: row.status, inclusive_dates: row.inclusive_dates, days: shared });
        }
    }
    if (result.conflicts.length) {
        const list = result.conflicts.map(c => `${c.leave_type} (${c.inclusive_dates || 'no dates text'}, ${c.status}) on ${showDays(c.days)}`).join(' and ');
        result.error = `Duplicate leave: this employee already has ${list}. Edit that leave instead, or choose other dates.`;
    }
    return result;
}

// Same, plus the number of days to be saved. Returns the reason to refuse, or null.
async function refusal(employeeId, details, stored) {
    const r = await examine(employeeId, details, stored);
    if (r.error) return r.error;
    if (r.holidays.length && Number(details.num_days) > r.correct_days) {
        return `Holidays are not counted as leave: ${r.holidays.map(h => `${showDay(h.date)} (${h.name})`).join('; ')}. These dates are ${plural(r.correct_days)} of leave, not ${plural(Number(details.num_days))}.`;
    }
    return null;
}

// Details that the original handlers refuse anyway: let them, so their messages stay the same
function refusedByOriginal(body) {
    const from = dayText(body.date_from);
    const to = dayText(body.date_to);
    const days = Number(body.num_days);
    return !Object.prototype.hasOwnProperty.call(LEAVE_BALANCE_FIELD, body.leave_type)
        || !Number.isFinite(days) || days <= 0
        || !!(from && to && to < from);
}

// Locked: the month is closed (month of filing) or the yearly rollover is pending. The original handlers
// check the same two rules, with the same helpers, and refuse with their own message.
async function lockedByOriginal(date) {
    try {
        await assertMonthOpen(db, date, 'Edit', 'leave application');
    } catch {
        return true;
    }
    return (await getRolloverStatus(db)).pending;
}

// One save at a time per employee, held until the original handler has answered. Without it, a double click
// or a second window could pass the check twice before the first leave is stored.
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

// An approved leave is edited as Undo -> save -> Approve. If Approve fails, the app writes the original
// details back (client/src/utils/corrections.js). That must always work, even for an old leave that breaks
// today's rules, or it would be left in Pending. Recognised by the correction history: the last saved
// edit was made on an approved leave, and these are exactly the values it had before.
async function isPutBack(app, body) {
    if (body.edit_context !== 'Approved') return false;
    const [rows] = await db.execute(
        "SELECT before_data FROM correction_log WHERE record_type = 'LEAVE' AND record_id = ? AND employee_id = ? ORDER BY id DESC LIMIT 1",
        [app.id, app.employee_id]
    );
    if (rows.length === 0) return false;
    let old;
    try { old = JSON.parse(rows[0].before_data); } catch { return false; }
    return old.status === 'Approved'
        && old.leave_type === body.leave_type
        && Number(old.num_days) === Number(body.num_days)
        && (old.inclusive_dates ?? null) === (body.inclusive_dates ?? null)
        && (old.date_from ?? null) === (body.date_from || null)
        && (old.date_to ?? null) === (body.date_to || null);
}

async function findApplication(id) {
    const [rows] = await db.execute('SELECT * FROM leave_applications WHERE id = ?', [id]);
    return rows[0] || null;
}

router.post('/api/leaves/apply', async (req, res, next) => {
    try {
        const body = req.body || {};
        if (!body.employee_id || refusedByOriginal(body)) return next();
        if (await lockedByOriginal(new Date())) return next();
        await holdEmployee(body.employee_id, res);
        const reason = await refusal(body.employee_id, body, null);
        if (reason) return res.status(400).json({ error: reason });
        next();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

const guardEdit = (saving) => async (req, res, next) => {
    try {
        const body = req.body || {};
        let app = await findApplication(req.params.id);
        if (!app || refusedByOriginal(body)) return next();
        if (saving) {
            await holdEmployee(app.employee_id, res);
            app = await findApplication(req.params.id); // it may have changed while waiting
            if (!app) return next();
        }
        const editable = saving ? ['Pending Approval'] : ['Pending Approval', 'Approved'];
        if (!editable.includes(app.status)) return next(); // refused by the original handler
        // the original edit handler accepts only real days written as YYYY-MM-DD
        if ([body.date_from, body.date_to].some(d => d && !isRealDay(d))) return next();
        if (await lockedByOriginal(app.applied_at)) return next();
        if (saving && await isPutBack(app, body)) return next();
        const reason = await refusal(app.employee_id, body, app);
        if (reason) return res.status(400).json({ error: reason });
        next();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
router.post('/api/leaves/:id/details/check', guardEdit(false));
router.put('/api/leaves/:id/details', guardEdit(true));

// For the form: the same answer before saving. Read-only.
// Body: leave_type, inclusive_dates, date_from, date_to and employee_id, or application_id when editing.
router.post('/api/leaves/day-check', async (req, res) => {
    try {
        const body = req.body || {};
        const stored = body.application_id ? await findApplication(body.application_id) : null;
        if (body.application_id && !stored) return res.status(404).json({ error: 'Application not found' });
        const employeeId = stored ? stored.employee_id : body.employee_id;
        if (!employeeId) return res.status(400).json({ error: 'Employee is required.' });
        const { correct_days, holidays, conflicts, error } = await examine(employeeId, body, stored);
        res.json({ correct_days, holidays, conflicts, problem: error });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
