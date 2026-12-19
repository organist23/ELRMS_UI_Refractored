const express = require('express');
const db = require('../db');
const { balanceSnapshot, insertLedgerEntry } = require('../helpers/ledger');
const { isClosedSql, assertMonthOpen } = require('../helpers/closedMonth');
const { getRolloverStatus, rolloverRequiredMessage, assertRolloverDone } = require('../helpers/rolloverGuard');
const { LEAVE_TYPES } = require('../constants');
const { LEAVE_BALANCE_FIELD } = require('../helpers/leaveTypes');

const router = express.Router();

// ============================================================
// CORRECTIONS (new - core logic untouched)
// Lets the admin correct a leave, tardy deduction or monetization. Balances are only ever changed
// by the EXISTING core endpoints, called by the app in this order:
//   Pending leave   : PUT /api/leaves/:id/details                        (no balance change)
//   Approved leave  : POST /api/leaves/undo -> PUT /api/leaves/:id/details -> POST /api/leaves/approve
//   Tardy (Deducted): POST /api/tardy/undo  -> PUT /api/tardy/:id/details  -> POST /api/tardy/redo
//   Monetization    : POST /api/monetization/:id/reverse (below)          -> POST /api/monetization
// The endpoints here only change a record's details, list monetizations, and reverse one
// monetization (the only new balance change: it gives back exactly what that monetization took).
// Every edit follows the same locks as the core: closed month and pending rollover.
// ============================================================

const fmt = (n) => parseFloat(Number(n).toFixed(3)).toString();

// ---------- Correction history (table correction_log, created by helpers/migrations.js) ----------
// One row per saved edit: the old and the new details, the optional reason and the logged-in admin.
// Rows are only ever added. Written in the same transaction as the change it describes.
const RECORD_TYPES = ['LEAVE', 'TARDY', 'MONETIZATION'];
const cleanNote = (note) => {
    const t = String(note ?? '').trim();
    return t ? t.slice(0, 500) : null;
};
// DATE column (local midnight) -> 'YYYY-MM-DD', as the edit form shows it
const dayText = (d) => {
    if (!d) return null;
    if (typeof d === 'string') return d.slice(0, 10);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
async function logCorrection(connection, { type, recordId, employeeId, before, after, note, changedBy }) {
    await connection.execute(
        'INSERT INTO correction_log (record_type, record_id, employee_id, before_data, after_data, note, changed_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [type, recordId, employeeId, JSON.stringify(before), JSON.stringify(after), cleanNote(note), changedBy || null]
    );
}
// The edit form sends what the record was when Edit was clicked (an approved leave is pending while
// its details are saved, between Undo Approval and Approve). Only these values are accepted.
const leaveContext = (v) => (v === 'Approved' ? 'Approved' : 'Pending Approval');
const tardyContext = (v) => (v === 'Deducted' ? 'Deducted' : 'Undone');

// ---------- Shared checks for leave / tardy details ----------
// Used twice: by the read-only "check" endpoints, which the app calls BEFORE the core Undo, and again
// by the save itself. So new values that would be refused are refused before anything is undone.

// Same privilege limits and Force Leave rule as POST /api/leaves/apply
const PRIVILEGE_LIMITS = {
    [LEAVE_TYPES.SPECIAL]: 3,
    [LEAVE_TYPES.FORCE]: 5,
    [LEAVE_TYPES.WELLNESS]: 5,
    [LEAVE_TYPES.SOLO_PARENT]: 7,
    [LEAVE_TYPES.MATERNITY]: 105,
    [LEAVE_TYPES.PATERNITY]: 7,
    [LEAVE_TYPES.SBW]: 30
};

// 'YYYY-MM-DD' that is a real calendar day (2026-02-30 is not)
const isRealDay = (d) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return false;
    const [y, m, day] = String(d).split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, day));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === day;
};

// Month lock (same as Approve / Reject / Undo) and rollover lock. Returns an error message or null.
async function leaveLockError(conn, app_data) {
    try {
        await assertMonthOpen(conn, app_data.applied_at, 'Edit', 'leave application');
    } catch (lock) {
        return lock.message;
    }
    const rollover = await getRolloverStatus(conn);
    if (rollover.pending) return rolloverRequiredMessage('Editing a leave', rollover.prevYear);
    return null;
}

// The balances the employee will have once an approved leave is undone (same amounts the core Undo
// gives back: the paid days to the leave's own balance, and to VL as well for Force Leave).
function balanceAfterUndo(balance, app_data) {
    const b = { ...balance };
    if (app_data.status !== 'Approved') return b;
    const paid = parseFloat(app_data.with_pay || 0);
    const field = LEAVE_BALANCE_FIELD[app_data.leave_type];
    if (field) b[field] = parseFloat(b[field] || 0) + paid;
    if (app_data.leave_type === LEAVE_TYPES.FORCE) b.vacation_leave = parseFloat(b.vacation_leave || 0) + paid;
    return b;
}

// Checks new leave details against a leave_balances row. Returns { error } or { clean }.
function checkLeaveDetails(body, balance) {
    const { leave_type, date_from, date_to, num_days } = body;
    const clean_from = date_from || null;
    const clean_to = date_to || null;
    if ((clean_from && !isRealDay(clean_from)) || (clean_to && !isRealDay(clean_to))) {
        return { error: 'Dates must be real calendar days in YYYY-MM-DD form.' };
    }
    if (clean_from && clean_to && clean_to < clean_from) {
        return { error: 'Invalid Date Range: "Date To" cannot be earlier than "Date From".' };
    }
    if (!Object.prototype.hasOwnProperty.call(LEAVE_BALANCE_FIELD, leave_type)) {
        return { error: `Unknown leave type: ${leave_type}` };
    }
    const days = Number(num_days);
    if (num_days === '' || num_days === null || num_days === undefined || !Number.isFinite(days) || days <= 0) {
        return { error: 'Number of days must be greater than 0.' };
    }
    if (PRIVILEGE_LIMITS[leave_type]) {
        const current_bal = parseFloat(balance[LEAVE_BALANCE_FIELD[leave_type]]);
        if (days > current_bal) {
            return { error: `Not enough credits in ${leave_type}. Remaining: ${current_bal.toFixed(3)}` };
        }
    }
    if (leave_type === LEAVE_TYPES.FORCE) {
        const vl_bal = parseFloat(balance.vacation_leave || 0);
        if (days > vl_bal) {
            return { error: `Not enough VL to cover Force Leave. Force Leave is deducted from VL. Remaining VL: ${vl_bal.toFixed(3)}` };
        }
    }
    return {
        clean: {
            leave_type, date_from: clean_from, date_to: clean_to, num_days,
            inclusive_dates: body.inclusive_dates ?? null, reason: body.reason ?? null,
        },
    };
}

// Month lock + rollover lock for a tardy record. Returns an error message or null.
async function tardyLockError(conn, tardy) {
    try {
        await assertMonthOpen(conn, tardy.deduction_date, 'Edit', 'tardiness record');
    } catch (lock) {
        return lock.message;
    }
    const rollover = await getRolloverStatus(conn);
    if (rollover.pending) return rolloverRequiredMessage('Editing a tardy deduction', rollover.prevYear);
    return null;
}

function checkTardyDetails(body) {
    const days = parseFloat(body.equivalent_day);
    if (!Number.isFinite(days) || days <= 0) return { error: 'Equivalent day must be greater than 0' };
    if (!body.period_text || !String(body.period_text).trim()) return { error: 'Period is required.' };
    return { clean: { equivalent_day: days, period_text: body.period_text, remarks: body.remarks || null } };
}

// ---------- Leave details: check only (read-only, called before Undo Approval) ----------
// For a pending leave the current balances are used; for an approved leave, the balances it will
// have after the core Undo Approval, which is exactly what the save will be checked against.
router.post('/api/leaves/:id/details/check', async (req, res) => {
    try {
        const [apps] = await db.execute('SELECT * FROM leave_applications WHERE id = ?', [req.params.id]);
        if (apps.length === 0) return res.status(404).json({ error: 'Application not found' });
        const app_data = apps[0];
        if (app_data.status !== 'Pending Approval' && app_data.status !== 'Approved') {
            return res.status(400).json({ error: 'Only pending or approved leaves can be edited.' });
        }
        const lock = await leaveLockError(db, app_data);
        if (lock) return res.status(400).json({ error: lock });
        const [balanceRows] = await db.execute('SELECT * FROM leave_balances WHERE employee_id = ?', [app_data.employee_id]);
        if (balanceRows.length === 0) return res.status(404).json({ error: 'Employee balance not found' });
        const checked = checkLeaveDetails(req.body, balanceAfterUndo(balanceRows[0], app_data));
        if (checked.error) return res.status(400).json({ error: checked.error });
        res.json({ ok: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ---------- Leave application details (Pending Approval only) ----------
// Same checks as POST /api/leaves/apply, except the "filing" check: the record already exists and is
// locked by its own month instead (assertMonthOpen on applied_at, like approve/reject/undo).
router.put('/api/leaves/:id/details', async (req, res) => {
    const { correction_note, edit_context } = req.body;
    try {
        const [apps] = await db.execute('SELECT * FROM leave_applications WHERE id = ?', [req.params.id]);
        if (apps.length === 0) return res.status(404).json({ error: 'Application not found' });
        const app_data = apps[0];
        if (app_data.status !== 'Pending Approval') {
            return res.status(400).json({ error: 'Only pending applications can be edited. Approved leaves are edited through Undo Approval first.' });
        }
        const lock = await leaveLockError(db, app_data);
        if (lock) return res.status(400).json({ error: lock });

        const [balanceRows] = await db.execute('SELECT * FROM leave_balances WHERE employee_id = ?', [app_data.employee_id]);
        if (balanceRows.length === 0) return res.status(404).json({ error: 'Employee balance not found' });
        const checked = checkLeaveDetails(req.body, balanceRows[0]);
        if (checked.error) return res.status(400).json({ error: checked.error });
        const n = checked.clean;

        // Employee, status and applied_at never change (applied_at decides the month lock)
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [locked] = await connection.execute('SELECT * FROM leave_applications WHERE id = ? AND status = ? FOR UPDATE', [req.params.id, 'Pending Approval']);
            if (locked.length === 0) throw Object.assign(new Error('Only pending applications can be edited.'), { status: 400 });
            const old = locked[0];
            await connection.execute(
                'UPDATE leave_applications SET leave_type = ?, date_from = ?, date_to = ?, num_days = ?, inclusive_dates = ?, reason = ? WHERE id = ? AND status = ?',
                [n.leave_type, n.date_from, n.date_to, n.num_days, n.inclusive_dates, n.reason, req.params.id, 'Pending Approval']
            );
            const context = leaveContext(edit_context);
            await logCorrection(connection, {
                type: 'LEAVE', recordId: old.id, employeeId: old.employee_id, note: correction_note, changedBy: req.adminUser,
                before: { status: context, leave_type: old.leave_type, date_from: dayText(old.date_from), date_to: dayText(old.date_to), num_days: fmt(old.num_days), inclusive_dates: old.inclusive_dates, reason: old.reason },
                after: { status: context, leave_type: n.leave_type, date_from: n.date_from, date_to: n.date_to, num_days: fmt(n.num_days), inclusive_dates: n.inclusive_dates, reason: n.reason },
            });
            await connection.commit();
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }
        res.json({ success: true });
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
});

// ---------- Tardy details: check only (read-only, called before Undo Deduction) ----------
router.post('/api/tardy/:id/details/check', async (req, res) => {
    try {
        const [rows] = await db.execute('SELECT * FROM tardy_deductions WHERE id = ?', [req.params.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Tardy record not found' });
        const tardy = rows[0];
        if (tardy.status !== 'Deducted' && tardy.status !== 'Undone') return res.status(400).json({ error: 'This tardy record cannot be edited.' });
        const lock = await tardyLockError(db, tardy);
        if (lock) return res.status(400).json({ error: lock });
        const checked = checkTardyDetails(req.body);
        if (checked.error) return res.status(400).json({ error: checked.error });
        res.json({ ok: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ---------- Tardy deduction details (Undone only: between the core Undo and Redo) ----------
router.put('/api/tardy/:id/details', async (req, res) => {
    const { correction_note, edit_context } = req.body;
    try {
        const [rows] = await db.execute('SELECT * FROM tardy_deductions WHERE id = ?', [req.params.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Tardy record not found' });
        const tardy = rows[0];
        if (tardy.status !== 'Undone') return res.status(400).json({ error: 'Only undone deductions can have their details changed.' });
        const lock = await tardyLockError(db, tardy);
        if (lock) return res.status(400).json({ error: lock });
        const checked = checkTardyDetails(req.body);
        if (checked.error) return res.status(400).json({ error: checked.error });
        const n = checked.clean;

        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [locked] = await connection.execute('SELECT * FROM tardy_deductions WHERE id = ? AND status = ? FOR UPDATE', [req.params.id, 'Undone']);
            if (locked.length === 0) throw Object.assign(new Error('Only undone deductions can have their details changed.'), { status: 400 });
            const old = locked[0];
            await connection.execute(
                'UPDATE tardy_deductions SET equivalent_day = ?, period_text = ?, remarks = ? WHERE id = ? AND status = ?',
                [n.equivalent_day, n.period_text, n.remarks, req.params.id, 'Undone']
            );
            const context = tardyContext(edit_context);
            await logCorrection(connection, {
                type: 'TARDY', recordId: old.id, employeeId: old.employee_id, note: correction_note, changedBy: req.adminUser,
                before: { status: context, equivalent_day: fmt(old.equivalent_day), period_text: old.period_text, remarks: old.remarks },
                after: { status: context, equivalent_day: fmt(n.equivalent_day), period_text: n.period_text, remarks: n.remarks },
            });
            await connection.commit();
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }
        res.json({ success: true });
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
});

// ---------- Monetizations ----------
// A monetization is one MONETIZED ledger row ("Monetization - VL x / SL y", see routes/monetization.js).
// A correction writes one MONETIZE_CORRECTED row whose description ends with "(ref #<id>)".
const parseMonetized = (desc) => {
    const vl = /VL ([\d.]+)/.exec(desc || '');
    const sl = /SL ([\d.]+)/.exec(desc || '');
    return { vl: vl ? parseFloat(vl[1]) : 0, sl: sl ? parseFloat(sl[1]) : 0 };
};
const refTag = (id) => `(ref #${id})`;
const FULL_MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

router.get('/api/monetization', async (req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT l.id, l.employee_id, e.full_name, l.transaction_desc, l.period_text, l.action_date,
                   ${isClosedSql('l.action_date')} AS is_closed,
                   (SELECT COUNT(*) FROM ledger c WHERE c.employee_id = l.employee_id AND c.transaction_type = 'MONETIZE_CORRECTED'
                      AND c.transaction_desc LIKE CONCAT('%(ref #', l.id, ')')) > 0 AS is_corrected
            FROM ledger l
            JOIN employees e ON l.employee_id = e.id
            WHERE l.transaction_type = 'MONETIZED'
            ORDER BY l.action_date DESC, l.id DESC
        `);
        res.json(rows.map(r => ({ ...r, ...parseMonetized(r.transaction_desc), is_closed: !!r.is_closed, is_corrected: !!r.is_corrected })));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Reverse one monetization so the app can record the corrected values with POST /api/monetization.
// Body: { vl_days, sl_days } = the NEW values; checked first so the follow-up monetize will succeed.
router.post('/api/monetization/:id/reverse', async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [rows] = await connection.execute("SELECT * FROM ledger WHERE id = ? AND transaction_type = 'MONETIZED' FOR UPDATE", [req.params.id]);
        if (rows.length === 0) throw new Error('Monetization not found');
        const entry = rows[0];

        await assertMonthOpen(connection, entry.action_date, 'Edit', 'monetization');
        await assertRolloverDone(connection, 'Editing a monetization');

        const [done] = await connection.execute(
            "SELECT id FROM ledger WHERE employee_id = ? AND transaction_type = 'MONETIZE_CORRECTED' AND transaction_desc LIKE ?",
            [entry.employee_id, `%${refTag(entry.id)}`]
        );
        if (done.length > 0) throw new Error('This monetization was already corrected. Edit the newer one instead.');

        const old = parseMonetized(entry.transaction_desc);
        // The new values must pass every check POST /api/monetization makes (same rounding to 3 decimals,
        // month 1-12, year 2000-2100, balances), so the follow-up monetize cannot be refused for them
        // after this reversal is saved.
        const days3 = (v) => (v === '' || v == null ? 0 : Math.round(Number(v) * 1000) / 1000);
        const nextVl = days3(req.body.vl_days);
        const nextSl = days3(req.body.sl_days);
        if (!Number.isFinite(nextVl) || nextVl < 0 || !Number.isFinite(nextSl) || nextSl < 0) throw new Error('VL and SL days must be 0 or more.');
        if (nextVl === 0 && nextSl === 0) throw new Error('Enter the VL and/or SL days to monetize.');
        const month = parseInt(req.body.month, 10);
        const year = parseInt(req.body.year, 10);
        if (!(month >= 1 && month <= 12)) throw new Error('Please select a valid month.');
        if (!(year >= 2000 && year <= 2100)) throw new Error('Please select a valid year.');

        const [balRows] = await connection.execute('SELECT * FROM leave_balances WHERE employee_id = ? FOR UPDATE', [entry.employee_id]);
        if (balRows.length === 0) throw new Error('Employee balance not found');
        const bal = balRows[0];
        const vlAfter = parseFloat(bal.vacation_leave || 0) + old.vl;
        const slAfter = parseFloat(bal.sick_leave || 0) + old.sl;
        if (nextVl > vlAfter + 1e-9) throw new Error(`Not enough VL to monetize ${fmt(nextVl)} days. VL available after the correction: ${vlAfter.toFixed(3)}`);
        if (nextSl > slAfter + 1e-9) throw new Error(`Not enough SL to monetize ${fmt(nextSl)} days. SL available after the correction: ${slAfter.toFixed(3)}`);

        await connection.execute(
            'UPDATE leave_balances SET vacation_leave = vacation_leave + ?, sick_leave = sick_leave + ? WHERE employee_id = ?',
            [old.vl, old.sl, entry.employee_id]
        );

        const [newBal] = await connection.execute('SELECT * FROM leave_balances WHERE employee_id = ?', [entry.employee_id]);
        const parts = [];
        if (old.vl > 0) parts.push(`VL ${fmt(old.vl)}`);
        if (old.sl > 0) parts.push(`SL ${fmt(old.sl)}`);
        // Not one of the leave card's special types: the card shows the restored days as "earned"
        // from the balance snapshot, with particulars = the text before "(".
        await insertLedgerEntry(connection, entry.employee_id, `MONETIZATION CORRECTED: Restored ${parts.join(' / ')} ${refTag(entry.id)}`, balanceSnapshot(newBal[0]), {
            transaction_type: 'MONETIZE_CORRECTED',
            leave_type: entry.leave_type,
            earned: old.vl + old.sl,
            remarks: 'Monetization corrected',
            period_text: entry.period_text,
        });

        await logCorrection(connection, {
            type: 'MONETIZATION', recordId: entry.id, employeeId: entry.employee_id, note: req.body.correction_note, changedBy: req.adminUser,
            before: { vl_days: fmt(old.vl), sl_days: fmt(old.sl), period_text: entry.period_text },
            after: { vl_days: fmt(nextVl), sl_days: fmt(nextSl), period_text: `${FULL_MONTHS[month - 1]} ${year}` },
        });

        await connection.commit();
        res.json({ success: true, restored: old });
    } catch (error) {
        await connection.rollback();
        res.status(400).json({ error: error.message });
    } finally {
        connection.release();
    }
});

// ---------- Correction history: read ----------
// Which records have a history (for the "History" links in the Approval Queue)
router.get('/api/corrections/summary', async (req, res) => {
    try {
        // Keyed by employee too: after importing an older backup, record ids can be reused by another
        // employee's record, which must not show this history.
        const [rows] = await db.execute('SELECT record_type, record_id, employee_id, COUNT(*) AS edits FROM correction_log GROUP BY record_type, record_id, employee_id');
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// All corrections of one record, oldest first
router.get('/api/corrections/:type/:id', async (req, res) => {
    const type = String(req.params.type || '').toUpperCase();
    if (!RECORD_TYPES.includes(type)) return res.status(400).json({ error: 'Unknown record type.' });
    try {
        const params = [type, req.params.id];
        let sql = 'SELECT * FROM correction_log WHERE record_type = ? AND record_id = ?';
        if (req.query.employee_id) { sql += ' AND employee_id = ?'; params.push(String(req.query.employee_id)); }
        const [rows] = await db.execute(sql + ' ORDER BY id', params);
        res.json(rows.map(r => ({ ...r, before_data: JSON.parse(r.before_data), after_data: JSON.parse(r.after_data) })));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// A monetization edit whose new values could not be recorded: the app recorded the original values
// again (core POST /api/monetization). This adds that outcome to the history of the edited record.
router.post('/api/corrections/monetization/:id/not-applied', async (req, res) => {
    try {
        const [last] = await db.execute(
            "SELECT * FROM correction_log WHERE record_type = 'MONETIZATION' AND record_id = ? ORDER BY id DESC LIMIT 1",
            [req.params.id]
        );
        if (last.length === 0) return res.status(404).json({ error: 'No correction found for this monetization.' });
        const prev = last[0];
        // Accepted only right after a reversal (not twice), when the only monetization recorded since
        // that reversal is the original values recorded again (not the new ones).
        if (String(prev.note || '').startsWith('Not applied:')) return res.status(409).json({ error: 'This outcome is already recorded.' });
        const [corr] = await db.execute(
            "SELECT id FROM ledger WHERE employee_id = ? AND transaction_type = 'MONETIZE_CORRECTED' AND transaction_desc LIKE ? ORDER BY id DESC LIMIT 1",
            [prev.employee_id, `%${refTag(prev.record_id)}`]
        );
        if (corr.length === 0) return res.status(409).json({ error: 'This monetization was not reversed.' });
        const [since] = await db.execute(
            "SELECT transaction_desc FROM ledger WHERE employee_id = ? AND transaction_type = 'MONETIZED' AND id > ? ORDER BY id",
            [prev.employee_id, corr[0].id]
        );
        const original = JSON.parse(prev.before_data);
        const recordedAgain = since.length === 1 && fmt(parseMonetized(since[0].transaction_desc).vl) === original.vl_days && fmt(parseMonetized(since[0].transaction_desc).sl) === original.sl_days;
        if (!recordedAgain) return res.status(409).json({ error: 'Only accepted when the original values were recorded again right after the reversal.' });
        await logCorrection(db, {
            type: 'MONETIZATION', recordId: prev.record_id, employeeId: prev.employee_id, changedBy: req.adminUser,
            before: JSON.parse(prev.after_data), after: JSON.parse(prev.before_data),
            note: `Not applied: ${cleanNote(req.body.reason) || 'the new values could not be recorded'}. The original values were recorded again.`,
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
