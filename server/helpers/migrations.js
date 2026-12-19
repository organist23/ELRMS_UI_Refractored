// Small additive schema migrations, run once at startup before the server accepts requests.
// Each one checks information_schema first, so running it again does nothing.

async function columnExists(db, table, column) {
    const [rows] = await db.execute(
        'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [table, column]
    );
    return rows[0].n > 0;
}

async function tableExists(db, table) {
    const [rows] = await db.execute(
        'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        [table]
    );
    return rows[0].n > 0;
}

async function runMigrations(db) {
    // 2026-11: remember how much of a tardy deduction was actually taken from VL, so Undo gives back
    // exactly that amount (when VL was too low, the rest was without pay and never deducted).
    if (!(await columnExists(db, 'tardy_deductions', 'deducted_with_pay'))) {
        await db.execute('ALTER TABLE tardy_deductions ADD COLUMN deducted_with_pay DECIMAL(10,3) NULL DEFAULT NULL AFTER equivalent_day');
        console.log('[Migration] Added tardy_deductions.deducted_with_pay');
    }

    // 2026-12: history of corrections (Edit in the Approval Queue). New table only; rows are only ever
    // added. Keeps the old and new details of each edited leave, tardy deduction or monetization.
    if (!(await tableExists(db, 'correction_log'))) {
        await db.execute(`CREATE TABLE IF NOT EXISTS correction_log (
            id INT AUTO_INCREMENT PRIMARY KEY,
            record_type VARCHAR(20) NOT NULL,
            record_id INT NOT NULL,
            employee_id VARCHAR(50) NOT NULL,
            before_data TEXT NOT NULL,
            after_data TEXT NOT NULL,
            note TEXT NULL,
            changed_by VARCHAR(50) NULL,
            changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            KEY correction_record (record_type, record_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        console.log('[Migration] Created correction_log');
    }
}

module.exports = { runMigrations };
