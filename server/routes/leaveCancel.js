const express = require('express');
const db = require('../db');
const { dayText } = require('../helpers/leaveDates');
const { examine, monthOrRolloverLock, holdEmployee, findApplication } = require('../helpers/leaveDayRules');

const router = express.Router();

// ============================================================
// CANCEL A LEAVE WITHOUT LEAVE DAYS (new - core logic untouched)
// For a saved leave whose days are all holidays (or Sundays): the correct number of days is 0, which Edit
// cannot save. Reject is not right either: rejecting a Force Leave moves its days from Force Leave to VL.
// The app first gives the days back with the EXISTING Undo Approval, then calls this. Here only the status
// changes, to Rejected, with a line in the correction history. No balance and no ledger row is changed.
// ============================================================

// Returns why this leave cannot be cancelled, or null
async function cannotCancel(app, statuses) {
    if (!statuses.includes(app.status)) return 'Only pending or approved leaves can be removed.';
    const lock = await monthOrRolloverLock(app.applied_at, 'Removing');
    if (lock) return lock;
    const r = await examine(app.employee_id, app, app);
    if (r.correct_days !== 0) return 'This leave still has leave days, so it cannot be removed here. Use Edit or Reject instead.';
    return null;
}

// Read-only, called before Undo Approval
router.post('/api/leaves/:id/cancel/check', async (req, res) => {
    try {
        const app = await findApplication(req.params.id);
        if (!app) return res.status(404).json({ error: 'Application not found' });
        const reason = await cannotCancel(app, ['Pending Approval', 'Approved']);
        if (reason) return res.status(400).json({ error: reason });
        res.json({ ok: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Pending leaves only: an approved one goes through Undo Approval first
router.post('/api/leaves/:id/cancel', async (req, res) => {
    try {
        let app = await findApplication(req.params.id);
        if (!app) return res.status(404).json({ error: 'Application not found' });
        await holdEmployee(app.employee_id, res);
        app = await findApplication(req.params.id); // it may have changed while waiting
        if (!app) return res.status(404).json({ error: 'Application not found' });
        const reason = await cannotCancel(app, ['Pending Approval']);
        if (reason) return res.status(400).json({ error: reason });
        const before = {
            status: req.body?.edit_context === 'Approved' ? 'Approved' : 'Pending Approval', leave_type: app.leave_type,
            date_from: dayText(app.date_from), date_to: dayText(app.date_to), num_days: String(Number(app.num_days)),
            inclusive_dates: app.inclusive_dates, reason: app.reason,
        };
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [result] = await connection.execute("UPDATE leave_applications SET status = 'Rejected' WHERE id = ? AND status = 'Pending Approval'", [app.id]);
            if (result.affectedRows !== 1) throw new Error('This leave was changed in the meantime. Please try again.');
            await connection.execute(
                "INSERT INTO correction_log (record_type, record_id, employee_id, before_data, after_data, note, changed_by) VALUES ('LEAVE', ?, ?, ?, ?, ?, ?)",
                [app.id, app.employee_id, JSON.stringify(before), JSON.stringify({ ...before, status: 'Rejected' }), 'Removed: these dates are holidays or Sundays, so no leave is needed.', req.adminUser || null]
            );
            await connection.commit();
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
