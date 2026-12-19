// Migration test on SCRATCH databases (elrms_test is not touched):
// A) old schema (schema.sql from main) + runMigrations  -> correction_log created; run again -> no change
// B) new schema.sql (fresh install)                     -> correction_log present; runMigrations -> no change
// C) the table created by A matches the one in B column by column
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const repo = 'C:/Users/Admin/Desktop/ELRMS_UI_Enhanced/ELRMS_refractor';
process.chdir(path.join(repo, 'server'));
const mysql = require(path.join(repo, 'server/node_modules/mysql2/promise'));
const { getDbConnectionConfig } = require(path.join(repo, 'server/dbConfig'));
require(path.join(repo, 'server/node_modules/dotenv')).config({ path: path.join(repo, 'server/.env'), quiet: true });
const { runMigrations } = require(path.join(repo, 'server/helpers/migrations'));
let pass = 0, fail = 0;
const check = (name, ok, info) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)}`); };

(async () => {
  const base = { ...getDbConnectionConfig() }; delete base.database;
  const root = await mysql.createConnection({ ...base, multipleStatements: true });
  const realDb = getDbConnectionConfig().database;
  const A = 'elrms_scratch_migration_a', B = 'elrms_scratch_migration_b';
  const cols = async (c, db) => JSON.stringify((await c.query(
    "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'correction_log' ORDER BY ORDINAL_POSITION", [db]))[0]);
  const tables = async (c, db) => (await c.query('SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME', [db]))[0].map(r => r.t);
  const realBefore = JSON.stringify(await tables(root, realDb));
  try {
    for (const d of [A, B]) { await root.query(`DROP DATABASE IF EXISTS ${d}`); await root.query(`CREATE DATABASE ${d} DEFAULT CHARACTER SET utf8mb4`); }
    const oldSchema = execSync('git show main:server/schema.sql', { cwd: repo }).toString().replace(/^\s*(CREATE DATABASE|USE)\b.*$/gim, '');
    const newSchema = fs.readFileSync(path.join(repo, 'server/schema.sql'), 'utf8').replace(/^\s*(CREATE DATABASE|USE)\b.*$/gim, '');
    { const o = execSync('git show main:server/schema.sql', { cwd: repo }).toString().split(/\r?\n/); const n = fs.readFileSync(path.join(repo, 'server/schema.sql'), 'utf8').split(/\r?\n/);
      check('new schema.sql = main schema.sql + added lines only (all ' + o.length + ' old lines unchanged, ' + (n.length - o.length) + ' added)', o.every((l, i) => n[i] === l) && n.length > o.length); }

    // A: existing install (old schema), app starts -> migration
    const a = await mysql.createConnection({ ...base, database: A, multipleStatements: true });
    await a.query(oldSchema);
    const aBefore = await tables(a, A);
    check('A: old schema has no correction_log', !aBefore.includes('correction_log'), aBefore);
    await runMigrations(a);
    const aAfter = await tables(a, A);
    check('A: migration created correction_log and nothing else', JSON.stringify(aAfter) === JSON.stringify([...aBefore, 'correction_log'].sort()), aAfter);
    const colsA = await cols(a, A);
    await runMigrations(a);
    check('A: running the migration again changes nothing', JSON.stringify(await tables(a, A)) === JSON.stringify(aAfter) && await cols(a, A) === colsA);
    // the table works: insert + read
    await a.query("INSERT INTO correction_log (record_type, record_id, employee_id, before_data, after_data, note, changed_by) VALUES ('LEAVE', 1, 'X', '{\"a\":1}', '{\"a\":2}', NULL, 'admin')");
    const [[row]] = await a.query('SELECT * FROM correction_log');
    check('A: table accepts a row; changed_at filled automatically', row.id === 1 && row.changed_at instanceof Date && JSON.parse(row.after_data).a === 2);
    const otherTablesA = JSON.stringify((await a.query("SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME <> 'correction_log' ORDER BY TABLE_NAME, ORDINAL_POSITION", [A]))[0]);
    await a.end();

    // B: fresh install with the new schema.sql
    const b = await mysql.createConnection({ ...base, database: B, multipleStatements: true });
    await b.query(newSchema);
    check('B: new schema.sql creates correction_log', (await tables(b, B)).includes('correction_log'));
    const colsB = await cols(b, B);
    await runMigrations(b);
    check('B: migration on a fresh install changes nothing', await cols(b, B) === colsB);
    check('C: table from the migration == table from schema.sql (every column, type, default, key)', colsA === colsB, { colsA, colsB });
    const otherTablesB = JSON.stringify((await b.query("SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME <> 'correction_log' ORDER BY TABLE_NAME, ORDINAL_POSITION", [B]))[0]);
    check('C: every other table is identical in both (no existing table changed)', otherTablesA === otherTablesB);
    await b.end();
  } catch (e) { fail++; console.log('ERROR', e.stack); }
  finally {
    for (const d of [A, B]) await root.query(`DROP DATABASE IF EXISTS ${d}`);
    check(`${realDb}: not touched by this test (same table list)`, JSON.stringify(await tables(root, realDb)) === realBefore);
    await root.end();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})();
