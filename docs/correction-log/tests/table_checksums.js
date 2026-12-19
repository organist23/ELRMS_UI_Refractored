// Prints CHECKSUM TABLE + row count for every table of the app database (read-only).
process.chdir('C:/Users/Admin/Desktop/ELRMS_UI_Enhanced/ELRMS_refractor/server');
const db = require('C:/Users/Admin/Desktop/ELRMS_UI_Enhanced/ELRMS_refractor/server/db');
(async () => {
  const [t] = await db.query('SHOW TABLES');
  const out = {};
  for (const r of t) {
    const n = Object.values(r)[0];
    const [[c]] = await db.query('CHECKSUM TABLE `' + n + '`');
    const [[k]] = await db.query('SELECT COUNT(*) n FROM `' + n + '`');
    out[n] = { rows: k.n, checksum: c.Checksum };
  }
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
})();
