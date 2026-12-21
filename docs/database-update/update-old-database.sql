-- ELRMS: update an older database. Safe to run more than once. No data is deleted.
-- 1) Back up the old database.  2) Select it (USE your_database;).  3) Run this script.

-- 1. Tardy Deductions: created only if the table is missing
CREATE TABLE IF NOT EXISTS tardy_deductions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id VARCHAR(50) NOT NULL,
    equivalent_day DECIMAL(10,3) NOT NULL,
    deducted_with_pay DECIMAL(10,3) NULL DEFAULT NULL,
    remarks TEXT,
    period_text VARCHAR(100) NULL,
    deduction_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'DEDUCTED',
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Tardy Deductions: the additional column, added only if it is missing
SET @add_column = IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tardy_deductions' AND COLUMN_NAME = 'deducted_with_pay') = 0,
    'ALTER TABLE tardy_deductions ADD COLUMN deducted_with_pay DECIMAL(10,3) NULL DEFAULT NULL AFTER equivalent_day',
    'SELECT ''deducted_with_pay is already there'' AS info'
);
PREPARE add_column FROM @add_column;
EXECUTE add_column;
DEALLOCATE PREPARE add_column;

-- 2. Correction Log: history of edits made from the Approval Queue
CREATE TABLE IF NOT EXISTS correction_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    record_type VARCHAR(20) NOT NULL,
    record_id INT NOT NULL,
    employee_id VARCHAR(50) NOT NULL,
    before_data TEXT NOT NULL,
    after_data TEXT NOT NULL,
    note TEXT NULL,
    changed_by VARCHAR(50) NULL,
    changed_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    KEY correction_record (record_type, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Holidays: the changes made in Settings > Holidays
CREATE TABLE IF NOT EXISTS holidays (
    id INT AUTO_INCREMENT PRIMARY KEY,
    holiday_date DATE NOT NULL,
    name VARCHAR(100) NOT NULL,
    kind VARCHAR(10) NOT NULL,
    created_by VARCHAR(50) NULL,
    created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY holiday_date (holiday_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Check: this should show 3 tables and 1 column
SELECT
    (SELECT COUNT(*) FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('tardy_deductions', 'correction_log', 'holidays')) AS tables_found,
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tardy_deductions' AND COLUMN_NAME = 'deducted_with_pay') AS column_found;
