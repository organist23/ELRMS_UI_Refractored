// Put the database back exactly as it was right before the security test (14:20:29 changes made by a
// stray old server). Source of truth: the full backup taken just before the test.
// usage: node restore_pre_test.js <server dir> <before backup .sql> [--apply]
const path = require('path');
const fs = require('fs');
const db = require(path.join(process.argv[2], 'db'));
const dump = fs.readFileSync(process.argv[3], 'utf8');
const APPLY = process.argv.includes('--apply');
const STAMP = '2026-12-18 14:20:29';
const TABLES = ['accrual_logs', 'admin_users', 'employees', 'leave_applications', 'leave_balances', 'ledger', 'tardy_deductions', 'yearly_action_logs', 'yearly_credits_archive'];

(async () => {
  const conn = await db.getConnection();
  const problems = [];
  try {
    // 1. load the backup's rows into temporary copies: before_<table>
    for (const t of TABLES) {
      await conn.query(`DROP TEMPORARY TABLE IF EXISTS before_${t}`);
      await conn.query(`CREATE TEMPORARY TABLE before_${t} LIKE ${t}`);
    }
    let loaded = 0;
    for (const m of dump.matchAll(/INSERT INTO\s+`([a-z_]+)`([\s\S]*?\);)\n/g)) {
      if (!TABLES.includes(m[1])) continue;
      await conn.query(`INSERT INTO before_${m[1]}${m[2]}`);
      loaded++;
    }
    await conn.beginTransaction();
    const q = async (s, p) => (await conn.query(s, p))[0];

    // 2. safety: every difference must be one of the 14:20:29 changes
    const [maxBefore] = await q('SELECT COALESCE(MAX(id),0) m FROM before_ledger');
    const addedLedger = await q('SELECT id, action_date FROM ledger WHERE id > ?', [maxBefore.m]);
    if (!addedLedger.every(r => r.action_date.toISOString && new Date(r.action_date).getTime() === new Date(STAMP.replace(' ', 'T')).getTime())) problems.push('a new ledger row is not from 14:20:29');
    const lbChanged = await q('SELECT b.employee_id, b.last_updated FROM leave_balances b LEFT JOIN before_leave_balances o ON o.employee_id=b.employee_id WHERE o.employee_id IS NULL OR o.last_updated <> b.last_updated');
    if (!lbChanged.every(r => new Date(r.last_updated).getTime() === new Date(STAMP.replace(' ', 'T')).getTime())) problems.push('a balance changed at another time');

    // 3. undo
    const r1 = await conn.query('DELETE FROM ledger WHERE id > ?', [maxBefore.m]);
    const r2 = await conn.query('DELETE FROM accrual_logs WHERE id NOT IN (SELECT id FROM before_accrual_logs)');
    const r3 = await conn.query('DELETE FROM yearly_credits_archive WHERE id NOT IN (SELECT id FROM before_yearly_credits_archive)');
    const r4 = await conn.query('DELETE FROM yearly_action_logs WHERE id NOT IN (SELECT id FROM before_yearly_action_logs)');
    const lbCols = (await q('SHOW COLUMNS FROM leave_balances')).map(c => c.Field).filter(c => c !== 'employee_id');
    const r5 = await conn.query(`UPDATE leave_balances b JOIN before_leave_balances o ON o.employee_id=b.employee_id SET ${lbCols.map(c => `b.\`${c}\` = o.\`${c}\``).join(', ')}`);
    const empCols = (await q('SHOW COLUMNS FROM employees')).map(c => c.Field).filter(c => c !== 'id');
    const r6 = await conn.query(`UPDATE employees e JOIN before_employees o ON o.id=e.id SET ${empCols.map(c => `e.\`${c}\` = o.\`${c}\``).join(', ')}`);

    // 4. verify every table is identical, row by row, to the backup
    const result = {};
    for (const t of TABLES) {
      const order = t === 'leave_balances' ? 'employee_id' : 'id';
      const a = JSON.stringify(await q(`SELECT * FROM ${t} ORDER BY ${order}`));
      const b = JSON.stringify(await q(`SELECT * FROM before_${t} ORDER BY ${order}`));
      result[t] = a === b ? 'identical' : 'DIFFERENT';
      if (a !== b) problems.push(`${t} differs`);
    }
    console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', backupStatementsLoaded: loaded,
      undone: { ledgerRows: r1[0].affectedRows, accrualLogs: r2[0].affectedRows, archiveRows: r3[0].affectedRows, actionLogs: r4[0].affectedRows, balancesRestored: r5[0].changedRows, employeesRestored: r6[0].changedRows },
      tables: result, problems }, null, 1));
    if (APPLY && problems.length === 0) { await conn.commit(); console.log('COMMITTED'); }
    else { await conn.rollback(); console.log(problems.length ? 'ROLLED BACK: checks failed' : 'ROLLED BACK (dry run)'); }
  } catch (e) { try { await conn.rollback(); } catch {} console.error('ERROR, ROLLED BACK:', e.message); process.exitCode = 1; }
  finally { conn.release(); process.exit(); }
})();
