const express = require('express');
const db = require('../db');
const { balanceSnapshot, insertLedgerEntry } = require('../helpers/ledger');
const { isClosedSql, assertMonthOpen } = require('../helpers/closedMonth');
const { getRolloverStatus, rolloverRequiredMessage } = require('../helpers/rolloverGuard');

const router = express.Router();

// ============================================================
// TARDY DEDUCTION ROUTES (New - Core logic untouched)
// ============================================================

// GET all tardy deductions (for Processed Applications tab)
router.get('/api/tardy', async (req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT t.*, e.full_name,
                   ${isClosedSql('t.deduction_date')} AS is_closed
            FROM tardy_deductions t
            JOIN employees e ON t.employee_id = e.id
            ORDER BY t.deduction_date DESC
        `);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST: Deduct equivalent day from VL
router.post('/api/tardy/deduct', async (req, res) => {
    const { employee_id, equivalent_day, period_text, remarks } = req.body;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // Yearly rollover pending: refuse new deductions until it is done (see helpers/rolloverGuard.js)
        const rollover = await getRolloverStatus(connection);
        if (rollover.pending) {
            await connection.rollback();
            return res.status(400).json({ error: rolloverRequiredMessage('Deducting for tardy', rollover.prevYear) });
        }

        // 1. Validate employee balance
        const [balRows] = await connection.execute(
            'SELECT * FROM leave_balances WHERE employee_id = ? FOR UPDATE',
            [employee_id]
        );
        if (balRows.length === 0) throw new Error('Employee balance not found');
        const bal = balRows[0];
        const currentVL = parseFloat(bal.vacation_leave || 0);
        const days = parseFloat(equivalent_day);

        if (!Number.isFinite(days) || days <= 0) throw new Error('Equivalent day must be greater than 0');

        // 2. Split pay math (same pattern as leave approve)
        const with_pay = Math.min(days, currentVL);
        const without_pay = Math.max(0, days - currentVL);

        // 3. Deduct from VL only
        await connection.execute(
            'UPDATE leave_balances SET vacation_leave = vacation_leave - ? WHERE employee_id = ?',
            [with_pay, employee_id]
        );

        // 4. Save tardy record
        const [result] = await connection.execute(
            'INSERT INTO tardy_deductions (employee_id, equivalent_day, deducted_with_pay, period_text, remarks, status) VALUES (?, ?, ?, ?, ?, ?)',
            [employee_id, days, with_pay, period_text, remarks || null, 'Deducted']
        );

        // 5. Write ledger snapshot
        const [newBal] = await connection.execute(
            'SELECT * FROM leave_balances WHERE employee_id = ?',
            [employee_id]
        );
        const b = newBal[0];
        const desc = `Tardy Deduction: ${days} days deducted from VL. Period: ${period_text}.`;

        await insertLedgerEntry(connection, employee_id, desc, balanceSnapshot(b), {
            transaction_type: 'TARDY',
            leave_type: 'VL',
            deducted_with_pay: with_pay,
            deducted_without_pay: without_pay,
            remarks: remarks || null,
            period_text: period_text,
        });

        await connection.commit();
        res.json({ success: true, message: `Deducted ${days} days from VL successfully.` });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ error: error.message });
    } finally {
        connection.release();
    }
});

// POST: Undo a tardy deduction
router.post('/api/tardy/undo', async (req, res) => {
    const { tardy_id } = req.body;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // 1. Get the tardy record
        const [rows] = await connection.execute('SELECT * FROM tardy_deductions WHERE id = ? FOR UPDATE', [tardy_id]);
        if (rows.length === 0) throw new Error('Tardy record not found');
        const tardy = rows[0];
        if (tardy.status !== 'Deducted') throw new Error('Only active deductions can be undone');

        // Check if the tardy record belongs to a closed month
        await assertMonthOpen(connection, tardy.deduction_date, 'Undo', 'tardiness record');

        // Give back only what was actually taken from VL. Rows saved before deducted_with_pay existed
        // have it NULL and fall back to the full amount (none of those had an unpaid part).
        const days = tardy.deducted_with_pay === null || tardy.deducted_with_pay === undefined
            ? parseFloat(tardy.equivalent_day)
            : parseFloat(tardy.deducted_with_pay);

        // 2. Restore VL
        await connection.execute(
            'UPDATE leave_balances SET vacation_leave = vacation_leave + ? WHERE employee_id = ?',
            [days, tardy.employee_id]
        );

        // 3. Update tardy status
        await connection.execute(
            'UPDATE tardy_deductions SET status = ? WHERE id = ?',
            ['Undone', tardy_id]
        );

        // 4. Write ledger snapshot
        const [newBal] = await connection.execute(
            'SELECT * FROM leave_balances WHERE employee_id = ?',
            [tardy.employee_id]
        );
        const b = newBal[0];
        const desc = `UNDO TARDY: Restored ${days} days to VL. Period: ${tardy.period_text}.`;

        await insertLedgerEntry(connection, tardy.employee_id, desc, balanceSnapshot(b), {
            transaction_type: 'UNDO',
            leave_type: 'VL',
            deducted_with_pay: days,
            remarks: tardy.remarks || null,
            period_text: tardy.period_text,
        });

        await connection.commit();
        res.json({ success: true, message: 'Tardy deduction undone successfully.' });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ error: error.message });
    } finally {
        connection.release();
    }
});

// POST: Redo a tardy deduction
router.post('/api/tardy/redo', async (req, res) => {
    const { tardy_id } = req.body;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // 1. Get the tardy record
        const [rows] = await connection.execute('SELECT * FROM tardy_deductions WHERE id = ? FOR UPDATE', [tardy_id]);
        if (rows.length === 0) throw new Error('Tardy record not found');
        const tardy = rows[0];
        if (tardy.status !== 'Undone') throw new Error('Only undone deductions can be redone');

        // Check if the tardy record belongs to a closed month
        await assertMonthOpen(connection, tardy.deduction_date, 'Redo', 'tardiness record');

        const days = parseFloat(tardy.equivalent_day);

        // 2. Validate current balance
        const [balRows] = await connection.execute(
            'SELECT * FROM leave_balances WHERE employee_id = ? FOR UPDATE',
            [tardy.employee_id]
        );
        const bal = balRows[0];
        const currentVL = parseFloat(bal.vacation_leave || 0);
        const with_pay = Math.min(days, currentVL);
        const without_pay = Math.max(0, days - currentVL);

        // 3. Re-deduct from VL
        await connection.execute(
            'UPDATE leave_balances SET vacation_leave = vacation_leave - ? WHERE employee_id = ?',
            [with_pay, tardy.employee_id]
        );

        // 4. Update tardy status back to Deducted
        await connection.execute(
            'UPDATE tardy_deductions SET status = ?, deducted_with_pay = ? WHERE id = ?',
            ['Deducted', with_pay, tardy_id]
        );

        // 5. Write ledger snapshot
        const [newBal] = await connection.execute(
            'SELECT * FROM leave_balances WHERE employee_id = ?',
            [tardy.employee_id]
        );
        const b = newBal[0];
        const desc = `REDO TARDY: Re-deducted ${days} days from VL. Period: ${tardy.period_text}.`;

        await insertLedgerEntry(connection, tardy.employee_id, desc, balanceSnapshot(b), {
            transaction_type: 'TARDY',
            leave_type: 'VL',
            deducted_with_pay: with_pay,
            deducted_without_pay: without_pay,
            remarks: tardy.remarks || null,
            period_text: tardy.period_text,
        });

        await connection.commit();
        res.json({ success: true, message: 'Tardy deduction re-applied successfully.' });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ error: error.message });
    } finally {
        connection.release();
    }
});

module.exports = router;
