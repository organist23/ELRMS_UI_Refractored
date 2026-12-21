const express = require('express');
const db = require('../db');
const { LEAVE_BALANCE_FIELD } = require('../helpers/leaveTypes');
const { LEAVE_TYPES } = require('../constants');
const { isRealDay, dayText } = require('../helpers/leaveDates');
const { examine, holidaysCounted, showDays, monthLock, monthOrRolloverLock, holdEmployee, findApplication } = require('../helpers/leaveDayRules');

const router = express.Router();

// ============================================================
// LEAVE DAY GUARD (new - core logic untouched)
// Runs BEFORE the existing handlers of
//   POST /api/leaves/apply               (Encode)
//   POST /api/leaves/:id/details/check   (Edit of an approved leave, before anything is undone)
//   PUT  /api/leaves/:id/details         (Edit)
//   POST /api/leaves/approve             (Approve)
// and refuses a leave that
//   - shares a leave day with another pending or approved leave of the same employee (any leave type),
//   - counts a holiday as a leave day (Maternity Leave runs in calendar days, so it may),
//   - has dates that cannot be read, because neither rule could be checked,
//   - on Approve: is of a type that needs credits for every day, and the credits do not cover it.
// Everything else goes on with next() to the original handler, with the request unchanged. The guard never
// changes the request, a leave, a balance or the ledger. Its only write is a line in the correction history
// when the admin confirms going on over a leave from a closed month.
// ============================================================

// Returns { error, can_confirm, correct_days } to refuse, or { over: [closed-month leaves] } to go on
async function decide(employeeId, details, stored, { confirmed = false, compare = false } = {}) {
    const r = await examine(employeeId, details, stored, { compare });
    if (r.error && !(r.can_confirm && confirmed)) return { error: r.error, can_confirm: r.can_confirm, correct_days: r.correct_days };
    if (r.holidays.length && Number(details.num_days) > r.correct_days) {
        return { error: holidaysCounted(r, details.num_days), can_confirm: false, correct_days: r.correct_days, holiday_counted: true };
    }
    return { error: null, over: r.conflicts };
}

const refuse = (res, d) => res.status(400).json(d.can_confirm ? { error: d.error, can_confirm: true } : { error: d.error });

// After a confirmed save: note it in the correction history of the closed-month leave
function logConfirmed(req, res, action, over) {
    if (!over.length) return;
    res.on('finish', async () => {
        if (res.statusCode !== 200) return;
        try {
            for (const c of over) {
                const old = await findApplication(c.id);
                const details = JSON.stringify({
                    status: old.status, leave_type: old.leave_type, date_from: dayText(old.date_from), date_to: dayText(old.date_to),
                    num_days: String(Number(old.num_days)), inclusive_dates: old.inclusive_dates, reason: old.reason,
                });
                await db.execute(
                    "INSERT INTO correction_log (record_type, record_id, employee_id, before_data, after_data, note, changed_by) VALUES ('LEAVE', ?, ?, ?, ?, ?, ?)",
                    [old.id, old.employee_id, details, details, `Another leave was ${action} on ${showDays(c.days)}: the admin confirmed that the days of this leave were already given back.`, req.adminUser || null]
                );
            }
        } catch (error) {
            console.error('[Leave guard] could not write the correction history:', error.message);
        }
    });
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

router.post('/api/leaves/apply', async (req, res, next) => {
    try {
        const body = req.body || {};
        if (!body.employee_id || refusedByOriginal(body)) return next();
        if (await monthOrRolloverLock(new Date(), 'Filing')) return next();
        await holdEmployee(body.employee_id, res);
        const d = await decide(body.employee_id, body, null, { confirmed: body.confirm_closed === true });
        if (d.error) return refuse(res, d);
        logConfirmed(req, res, 'filed', d.over);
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
        if (await monthOrRolloverLock(app.applied_at, 'Editing')) return next();
        if (saving && await isPutBack(app, body)) return next();
        const d = await decide(app.employee_id, body, app, { confirmed: body.confirm_closed === true });
        if (d.error) return refuse(res, d);
        if (saving) logConfirmed(req, res, 'moved by an edit to days', d.over);
        next();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
router.post('/api/leaves/:id/details/check', guardEdit(false));
router.put('/api/leaves/:id/details', guardEdit(true));

// Leave types that may not be without pay: filing and editing refuse them when the credits are short, so Approve
// must too (other leaves may have used the credits since). Vacation and Sick Leave may be partly without pay.
// Force Leave is left out on purpose: a refused one would have to be rejected, and Reject moves all its days to VL
// even when Force Leave has none left (see docs/approve-credit-check/PLAN.md).
const NEEDS_FULL_CREDITS = [LEAVE_TYPES.SPECIAL, LEAVE_TYPES.WELLNESS, LEAVE_TYPES.SOLO_PARENT, LEAVE_TYPES.MATERNITY, LEAVE_TYPES.PATERNITY, LEAVE_TYPES.SBW];

// Returns why the credits do not cover this leave, or null. Read-only.
async function creditsShort(app) {
    if (!NEEDS_FULL_CREDITS.includes(app.leave_type)) return null;
    const [rows] = await db.execute('SELECT * FROM leave_balances WHERE employee_id = ?', [app.employee_id]);
    if (rows.length === 0) return null; // left to the original handler
    const credits = parseFloat(rows[0][LEAVE_BALANCE_FIELD[app.leave_type]] || 0);
    const needed = parseFloat(app.num_days || 0);
    if (needed <= credits) return null;
    return `Not enough credits in ${app.leave_type}. Remaining: ${credits.toFixed(3)}, needed: ${needed.toFixed(3)}. `
        + (credits > 0 ? 'Click Edit to shorten the leave, or Reject it.' : 'Reject this leave.');
}

// Approve. A leave filed before these rules, or before a holiday was added, was never checked.
// A leave that was approved before and then undone (Undo keeps with_pay / without_pay) is different:
//   - approved again by the edit steps in client/src/utils/corrections.js: always allowed. The new details were
//     checked when they were saved, and the original ones must be able to go back;
//   - approved again by hand (the Approve button sends manual: true): holidays are checked, but an older
//     duplicate that was already approved once may be approved again. The credits are checked as well.
router.post('/api/leaves/approve', async (req, res, next) => {
    try {
        const body = req.body || {};
        let app = await findApplication(body.application_id);
        if (!app) return next();
        await holdEmployee(app.employee_id, res);
        app = await findApplication(body.application_id); // it may have changed while waiting
        if (!app || app.status !== 'Pending Approval') return next();
        const approvedBefore = Number(app.with_pay) + Number(app.without_pay) > 0;
        if (approvedBefore && body.manual !== true) return next();
        if (await monthLock(app.applied_at, 'Approve')) return next();
        const short = await creditsShort(app);
        if (short) return refuse(res, { error: short });
        const d = await decide(app.employee_id, app, app, { compare: !approvedBefore, confirmed: body.confirm_closed === true });
        if (d.error) {
            if (d.correct_days === null) {
                if (approvedBefore) return next(); // its dates could never be read
                d.error += ' Click Edit to fix them, then approve.';
            } else if (d.correct_days === 0) {
                d.error += ' Click Edit, then Remove This Leave.';
            } else if (d.holiday_counted) {
                d.error += ' Click Edit and save it, then approve.';
            }
            return refuse(res, d);
        }
        logConfirmed(req, res, 'approved', d.over);
        next();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// For the form: the same answer before saving. Read-only.
// Body: leave_type, inclusive_dates, date_from, date_to, typed (the text was typed by hand), and employee_id,
// or application_id when editing.
router.post('/api/leaves/day-check', async (req, res) => {
    try {
        const body = req.body || {};
        const stored = body.application_id ? await findApplication(body.application_id) : null;
        if (body.application_id && !stored) return res.status(404).json({ error: 'Application not found' });
        const employeeId = stored ? stored.employee_id : body.employee_id;
        if (!employeeId) return res.status(400).json({ error: 'Employee is required.' });
        const { error, ...answer } = await examine(employeeId, { ...body, num_days: undefined, typed: body.typed === true && !stored }, stored);
        res.json({ ...answer, problem: error });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
