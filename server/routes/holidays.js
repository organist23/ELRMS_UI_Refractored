const express = require('express');
const db = require('../db');
const { isClosedSql } = require('../helpers/closedMonth');
const { automaticOn, ensureTable, listHolidays, holidayMap } = require('../helpers/holidays');
const { CALENDAR_DAY_LEAVES, isRealDay, coveredDays, splitLeaveDays } = require('../helpers/leaveDates');

const router = express.Router();

// ============================================================
// HOLIDAYS (new - core logic untouched)
// The list in Settings > Holidays. Only the `holidays` table is written here: changing a holiday never
// changes a leave, a balance or the ledger. /affected only lists the leaves to look at.
// ============================================================

const validYear = (y) => Number.isInteger(y) && y >= 2000 && y <= 2100;
const validDate = (d) => isRealDay(d) && validYear(Number(d.slice(0, 4)));
const BAD_DATE = 'Please choose a valid date.';

router.get('/api/holidays', async (req, res) => {
    try {
        const year = req.query.year === undefined ? new Date().getFullYear() : Number(req.query.year);
        if (!validYear(year)) return res.status(400).json({ error: 'Please choose a year from 2000 to 2100.' });
        res.json({ year, holidays: await listHolidays(year) });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Leaves to look at for one date. Pending and approved only. Read-only.
// - The date is a holiday: leaves on it that are saved with more days than they should have.
// - The date is not (or no longer) a holiday: leaves on it that are saved with fewer whole days. A half day
//   (such as 0.5) is not a missing day.
// `unreadable`: leaves whose dates cannot be read, so they could not be checked.
router.get('/api/holidays/affected', async (req, res) => {
    try {
        const date = String(req.query.date || '');
        if (!validDate(date)) return res.status(400).json({ error: BAD_DATE });
        const [rows] = await db.execute(`
            SELECT l.id, l.employee_id, e.full_name, l.leave_type, l.inclusive_dates, l.date_from, l.date_to,
                   l.num_days, l.status, l.applied_at, ${isClosedSql('l.applied_at')} AS is_closed
            FROM leave_applications l
            JOIN employees e ON l.employee_id = e.id
            WHERE l.status IN ('Pending Approval', 'Approved')
            ORDER BY e.full_name, l.id
        `);
        const all = rows.filter(r => !CALENDAR_DAY_LEAVES.includes(r.leave_type)).map(r => ({ r, days: coveredDays(r) }));
        const hits = all.filter(({ days }) => days && days.includes(date));
        const holidays = await holidayMap([date, ...hits.flatMap(({ days }) => days)]);
        const isHoliday = holidays.has(date);
        const isSunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0; // never a leave day, holiday or not
        const leaves = hits
            .map(({ r, days }) => ({
                id: r.id, employee_id: r.employee_id, full_name: r.full_name, leave_type: r.leave_type,
                inclusive_dates: r.inclusive_dates, status: r.status, is_closed: Number(r.is_closed) === 1,
                num_days: Number(r.num_days), correct_days: splitLeaveDays(days, r.leave_type, holidays).charged.length,
            }))
            .filter(l => !isSunday && (isHoliday ? l.num_days > l.correct_days : Number.isInteger(l.num_days) && l.num_days < l.correct_days));
        const unreadable = all.filter(({ days }) => !days).map(({ r }) => ({
            id: r.id, full_name: r.full_name, leave_type: r.leave_type, inclusive_dates: r.inclusive_dates, status: r.status,
        }));
        res.json({ date, leaves, unreadable });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Add a proclaimed or local holiday
router.post('/api/holidays', async (req, res) => {
    try {
        const date = String(req.body?.date || '');
        const name = String(req.body?.name || '').trim();
        if (!validDate(date)) return res.status(400).json({ error: BAD_DATE });
        if (!name) return res.status(400).json({ error: 'Please enter the name of the holiday.' });
        if (name.length > 100) return res.status(400).json({ error: 'The name can have up to 100 characters.' });
        const auto = automaticOn(date);
        if (auto) return res.status(400).json({ error: `${auto.name} is already an automatic holiday on that date. If it is turned off, turn it on again.` });
        await ensureTable();
        await db.execute(
            "INSERT INTO holidays (holiday_date, name, kind, created_by) VALUES (?, ?, 'ADDED', ?)",
            [date, name, req.adminUser || null]
        );
        res.json({ success: true });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(400).json({ error: 'There is already a holiday on that date.' });
        res.status(500).json({ error: error.message });
    }
});

// Turn an automatic holiday off (moved or not observed that year) or on again
router.put('/api/holidays/automatic', async (req, res) => {
    try {
        const date = String(req.body?.date || '');
        if (!validDate(date)) return res.status(400).json({ error: BAD_DATE });
        if (typeof req.body.active !== 'boolean') return res.status(400).json({ error: 'Please say whether the holiday is on or off.' });
        const auto = automaticOn(date);
        if (!auto) return res.status(404).json({ error: 'There is no automatic holiday on that date.' });
        await ensureTable();
        if (req.body.active) {
            await db.execute("DELETE FROM holidays WHERE holiday_date = ? AND kind = 'OFF'", [date]);
        } else {
            await db.execute(
                "INSERT IGNORE INTO holidays (holiday_date, name, kind, created_by) VALUES (?, ?, 'OFF', ?)",
                [date, auto.name, req.adminUser || null]
            );
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Remove a holiday that was added in Settings
router.delete('/api/holidays/:id', async (req, res) => {
    try {
        await ensureTable();
        const [result] = await db.execute("DELETE FROM holidays WHERE id = ? AND kind = 'ADDED'", [req.params.id]);
        if (result.affectedRows === 0) return res.status(404).json({ error: 'Holiday not found.' });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
