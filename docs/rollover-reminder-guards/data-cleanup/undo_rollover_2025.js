// Undo the mistaken "2025 -> 2026" rollover run on 2026-12-18 13:24:45.
// usage: node undo_rollover_2025.js <server dir> [--apply]
// Without --apply: dry run (everything inside a transaction, then ROLLBACK).
// With --apply: COMMIT only if every safety check passes; otherwise ROLLBACK.
const path = require('path');
const db = require(path.join(process.argv[2], 'db'));
const APPLY = process.argv.includes('--apply');
const PRIV = [['sp_bal', 'special_leave'], ['fl_bal', 'force_leave'], ['wl_bal', 'wellness_leave'], ['spl_bal', 'solo_parent_leave'], ['mat_bal', 'maternity_leave'], ['pat_bal', 'paternity_leave'], ['sbw_bal', 'special_benefits_for_women']];
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;
const problems = [];
const need = (ok, msg) => { if (!ok) problems.push(msg); };

(async () => {
  const conn = await db.getConnection();
  await conn.beginTransaction();
  try {
    const q = async (s, p) => (await conn.query(s, p))[0];
    const logs = await q("SELECT * FROM yearly_action_logs ORDER BY id FOR UPDATE");
    need(logs.length === 2 && logs.every(l => l.year === 2025), 'unexpected yearly_action_logs: ' + JSON.stringify(logs));
    const rolls = await q("SELECT * FROM ledger WHERE transaction_type='ROLLOVER' ORDER BY id FOR UPDATE");
    need(rolls.length === 184, `expected 184 ROLLOVER rows, found ${rolls.length}`);
    need(rolls.every(r => r.transaction_desc === 'Yearly Initialization (2025 -> 2026): Balances Forwarded & Privilege Leaves Reset'), 'ROLLOVER description differs');
    const maxRoll = Math.max(...rolls.map(r => r.id));
    const later = await q('SELECT COUNT(*) n FROM ledger WHERE id > ?', [maxRoll]);
    need(later[0].n === 0, `ledger has ${later[0].n} rows after the rollover; refusing`);
    const archive = await q('SELECT * FROM yearly_credits_archive ORDER BY id FOR UPDATE');
    need(archive.length === 184 && archive.every(a => a.year === 2025), 'unexpected archive rows');

    let privRestored = 0, fwdRestored = 0;
    for (const r of rolls) {
      const [b] = await q('SELECT * FROM leave_balances WHERE employee_id=? FOR UPDATE', [r.employee_id]);
      const [prev] = await q('SELECT * FROM ledger WHERE employee_id=? AND id<? ORDER BY id DESC LIMIT 1', [r.employee_id, r.id]);
      const [reg] = await q("SELECT * FROM ledger WHERE employee_id=? AND transaction_type='REGISTRATION' ORDER BY id LIMIT 1", [r.employee_id]);
      need(!!prev, `${r.employee_id}: no ledger row before the rollover`);
      need(!!reg, `${r.employee_id}: no registration row`);
      if (!prev || !reg) continue;
      // nothing changed balances after the rollover: current values = rollover snapshot
      need(eq(b.vacation_leave, r.vl_bal) && eq(b.sick_leave, r.sl_bal), `${r.employee_id}: VL/SL changed after the rollover`);
      for (const [l, c] of PRIV) need(eq(b[c], r[l]), `${r.employee_id}: ${c} changed after the rollover`);
      // the rollover did not change VL/SL itself
      need(eq(prev.vl_bal, r.vl_bal) && eq(prev.sl_bal, r.sl_bal), `${r.employee_id}: VL/SL differ between last snapshot and rollover`);
      // forwarded now = balance (set by the rollover); before = registration value (= bbw, set together at registration)
      need(eq(b.forwarded_vl, b.vacation_leave) && eq(b.forwarded_sl, b.sick_leave), `${r.employee_id}: forwarded is not the rollover value`);
      need(eq(reg.vl_bal, b.bbw_vl) && eq(reg.sl_bal, b.bbw_sl), `${r.employee_id}: registration value and BBW disagree (${reg.vl_bal}/${b.bbw_vl})`);
      const arch = archive.find(a => a.employee_id === r.employee_id);
      need(arch && eq(arch.vl_forwarded, b.forwarded_vl) && eq(arch.sl_forwarded, b.forwarded_sl), `${r.employee_id}: archive row does not match`);

      const set = PRIV.map(([, c]) => `${c} = ?`).join(', ');
      await conn.execute(`UPDATE leave_balances SET ${set}, forwarded_vl = ?, forwarded_sl = ? WHERE employee_id = ?`,
        [...PRIV.map(([l]) => prev[l]), reg.vl_bal, reg.sl_bal, r.employee_id]);
      if (PRIV.some(([l, c]) => !eq(prev[l], b[c]))) privRestored++;
      if (!eq(reg.vl_bal, b.forwarded_vl) || !eq(reg.sl_bal, b.forwarded_sl)) fwdRestored++;
    }
    const delLedger = await conn.execute(`DELETE FROM ledger WHERE transaction_type='ROLLOVER' AND id IN (${rolls.map(() => '?').join(',')})`, rolls.map(r => r.id));
    const delArch = await conn.execute('DELETE FROM yearly_credits_archive WHERE year = 2025');
    const delLogs = await conn.execute('DELETE FROM yearly_action_logs WHERE year = 2025');

    // after-checks
    const left = await q("SELECT (SELECT COUNT(*) FROM ledger WHERE transaction_type='ROLLOVER') r, (SELECT COUNT(*) FROM yearly_credits_archive) a, (SELECT COUNT(*) FROM yearly_action_logs) l");
    need(left[0].r === 0 && left[0].a === 0 && left[0].l === 0, 'rows left: ' + JSON.stringify(left));
    need(delLedger[0].affectedRows === 184 && delArch[0].affectedRows === 184 && delLogs[0].affectedRows === 2, 'unexpected delete counts');
    const sample = await q("SELECT b.employee_id, b.wellness_leave, b.special_leave, b.force_leave, b.forwarded_vl, b.vacation_leave FROM leave_balances b JOIN employees e ON e.id=b.employee_id WHERE e.is_active=1 AND b.wellness_leave < 5 ORDER BY b.employee_id LIMIT 3");

    console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', employees: rolls.length, privilegesRestored: privRestored, forwardedRestored: fwdRestored,
      deleted: { ledger: delLedger[0].affectedRows, archive: delArch[0].affectedRows, logs: delLogs[0].affectedRows }, sampleAfter: sample, problems }, null, 1));
    if (APPLY && problems.length === 0) { await conn.commit(); console.log('COMMITTED'); }
    else { await conn.rollback(); console.log(problems.length ? 'ROLLED BACK: safety checks failed' : 'ROLLED BACK (dry run)'); }
  } catch (e) { await conn.rollback(); console.error('ERROR, ROLLED BACK:', e.message); process.exitCode = 1; }
  finally { conn.release(); process.exit(); }
})();
