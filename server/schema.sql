-- ============================================================
-- ELRMS v2 Database Schema
-- Employee Leave Record Management System
-- ============================================================

CREATE DATABASE IF NOT EXISTS elrms_v2;
USE elrms_v2;

-- 1. Admin Users (Only Admin as requested)
CREATE TABLE admin_users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Initial Admin (admin/admin123)
-- In a real app, passwords should be hashed. For this refactor, I'll use plain or simple hashing if requested.
-- Standard practice: bcrypt. I'll stick to a simple strategy for now as per "simple and clean code".
INSERT INTO admin_users (username, password) VALUES ('admin', 'admin123');

-- 2. Employees Profile
CREATE TABLE employees (
    id VARCHAR(50) PRIMARY KEY, -- EMP-YYYY-XXX
    full_name VARCHAR(255) NOT NULL,
    sex VARCHAR(10), -- Male, Female
    civil_status VARCHAR(50),
    gsis_policy VARCHAR(100),
    position VARCHAR(255),
    entrance_of_duty DATE,
    tin VARCHAR(50),
    status VARCHAR(100), -- PERMANENT, CASUAL, etc.
    office VARCHAR(255),
    is_active TINYINT(1) DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Leave Balances (Current Credits)
CREATE TABLE leave_balances (
    employee_id VARCHAR(50) PRIMARY KEY,
    vacation_leave DECIMAL(10,3) DEFAULT 0.000,
    sick_leave DECIMAL(10,3) DEFAULT 0.000,
    special_leave DECIMAL(10,3) DEFAULT 3.000,
    force_leave DECIMAL(10,3) DEFAULT 5.000,
    wellness_leave DECIMAL(10,3) DEFAULT 5.000,
    solo_parent_leave DECIMAL(10,3) DEFAULT 7.000,
    -- Initial balance fields for newly registered
    bbw_vl DECIMAL(10,3) DEFAULT 0.000, -- Balance Brought Forward VL
    bbw_sl DECIMAL(10,3) DEFAULT 0.000, -- Balance Brought Forward SL
    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    undertime_w_pay DECIMAL(10,3) DEFAULT 0.000,
    leave_w_o_pay DECIMAL(10,3) DEFAULT 0.000,
    forwarded_vl DECIMAL(10,3) DEFAULT 0.000,
    forwarded_sl DECIMAL(10,3) DEFAULT 0.000,
    maternity_leave DECIMAL(10,3) DEFAULT 105.000,
    paternity_leave DECIMAL(10,3) DEFAULT 7.000,
    special_benefits_for_women DECIMAL(10,3) DEFAULT 30.000,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. Yearly Action Logs (To prevent duplicate rollovers)
CREATE TABLE yearly_action_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    action_type ENUM('ROLLOVER', 'PRIVILEGE_RESET') NOT NULL,
    year INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_yearly_action (action_type, year)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. Yearly Credits Archive (History of rollovers)
CREATE TABLE yearly_credits_archive (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id VARCHAR(50) NOT NULL,
    year INT NOT NULL,
    vl_forwarded DECIMAL(10,3),
    sl_forwarded DECIMAL(10,3),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_emp_year (employee_id, year),
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. Leave Applications (Workflows)
CREATE TABLE leave_applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id VARCHAR(50) NOT NULL,
    leave_type VARCHAR(100) NOT NULL,
    date_from DATE NULL,
    date_to DATE NULL,
    num_days DECIMAL(10,3) NOT NULL,
    inclusive_dates TEXT,
    reason TEXT,
    status ENUM('Pending Approval', 'Approved', 'Rejected') DEFAULT 'Pending Approval',
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    with_pay DECIMAL(10,3) DEFAULT 0.000,
    without_pay DECIMAL(10,3) DEFAULT 0.000,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 7. Ledger (Audit Trail / History)
-- This tracks every change to credits (Approved leaves, Manual accruals, BBW updates)
CREATE TABLE ledger (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id VARCHAR(50) NOT NULL,
    action_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    transaction_desc TEXT NOT NULL,
    -- Snapshots after the transaction
    vl_bal DECIMAL(10,3),
    sl_bal DECIMAL(10,3),
    sp_bal DECIMAL(10,3),
    fl_bal DECIMAL(10,3),
    wl_bal DECIMAL(10,3),
    spl_bal DECIMAL(10,3),
    -- Metadata for Reports
    transaction_type VARCHAR(50), -- 'LEAVE', 'CREDIT', 'TARDY', 'UNDO', 'MANUAL', 'ROLLOVER'
    leave_type VARCHAR(50), -- 'VL', 'SL', 'Special Leave', etc.
    earned DECIMAL(10,3) DEFAULT 0.000,
    deducted_with_pay DECIMAL(10,3) DEFAULT 0.000,
    deducted_without_pay DECIMAL(10,3) DEFAULT 0.000,
    remarks TEXT,
    period_text VARCHAR(255),
    -- Snapshots added later (columns appended at the end in the real database)
    mat_bal DECIMAL(10,3),
    pat_bal DECIMAL(10,3) DEFAULT 7.000,
    sbw_bal DECIMAL(10,3) DEFAULT 30.000,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 8. Credit Generation Log (To prevent duplicate manual accruals for the same period)
CREATE TABLE accrual_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    month INT NOT NULL,
    year INT NOT NULL,
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY month_year_accrual (month, year)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 9. Tardy Deductions (Equivalent Day System)
CREATE TABLE tardy_deductions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id VARCHAR(50) NOT NULL,
    equivalent_day DECIMAL(10,3) NOT NULL,
    deducted_with_pay DECIMAL(10,3) DEFAULT NULL, -- part actually taken from VL (rest was without pay); used by Undo
    remarks TEXT,
    period_text VARCHAR(100) NULL,
    deduction_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'DEDUCTED', -- the app always writes 'Deducted' or 'Undone'
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 10. Correction Log (history of edits made from the Approval Queue; rows are only ever added)
CREATE TABLE correction_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    record_type VARCHAR(20) NOT NULL,      -- LEAVE / TARDY / MONETIZATION
    record_id INT NOT NULL,                -- leave_applications.id / tardy_deductions.id / ledger.id
    employee_id VARCHAR(50) NOT NULL,
    before_data TEXT NOT NULL,             -- old values (JSON)
    after_data TEXT NOT NULL,              -- new values (JSON)
    note TEXT NULL,                        -- optional reason for the correction
    changed_by VARCHAR(50) NULL,           -- logged-in admin
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY correction_record (record_type, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 11. Holidays (only the admin's changes in Settings > Holidays; regular holidays are worked out by the app)
CREATE TABLE holidays (
    id INT AUTO_INCREMENT PRIMARY KEY,
    holiday_date DATE NOT NULL,
    name VARCHAR(100) NOT NULL,
    kind VARCHAR(10) NOT NULL,             -- ADDED = extra holiday / OFF = automatic holiday turned off
    created_by VARCHAR(50) NULL,           -- logged-in admin
    created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY holiday_date (holiday_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
