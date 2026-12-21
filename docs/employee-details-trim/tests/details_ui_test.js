// Browser E2E: the Employee Details card without the six items that are on the Leave Card Report.
// Harness of leave-day-guard: real screens, real server, real database, always rolled back.
// usage: node details_ui_test.js <scratch dir> [picture file]   (needs the Vite dev server on :5173)
const path = require('path');
const fs = require('fs');
const scratch = path.resolve(process.argv[2]);
const picture = process.argv[3] && path.resolve(process.argv[3]); // before the harness, which changes the folder
const { run, browser, check, sleep } = require('../../leave-day-guard/tests/harness');

run(async ({ q, token }) => {
  const [{ id: E }] = await q('SELECT e.id FROM employees e JOIN leave_balances b ON b.employee_id = e.id WHERE e.is_active = 1 ORDER BY e.id LIMIT 1');
  // made-up details, inside the transaction only
  await q('UPDATE employees SET ? WHERE id = ?', [{ full_name: 'SAMPLE, EMPLOYEE', position: 'SAMPLE POSITION', civil_status: 'WIDOWED', tin: '111222333', gsis_policy: '444555666', status: 'PERMANENT', office: 'SAMPLEOFC', entrance_of_duty: '2022-08-30' }, E]);
  const credits = { vacation_leave: 12.345, sick_leave: 23.456, special_leave: 2, force_leave: 4, wellness_leave: 3 };
  await q('UPDATE leave_balances SET ? WHERE employee_id = ?', [credits, E]);
  const [emp] = await q('SELECT * FROM employees WHERE id = ?', [E]);

  const b = await browser(token, scratch);
  const CARD = `[...document.querySelectorAll('.premium-card')].find(c => c.textContent.includes('Employee Details'))`;
  const card = () => b.js(`(${CARD}?.innerText || '').replace(/\\s+/g, ' ')`);
  try {
    await b.go('#/employees'); await b.setVal('input[placeholder^="Search by ID"]', E); await sleep(1500);
    await b.js(`[...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes('SAMPLE, EMPLOYEE')).click(); true`); await sleep(1000);
    const row = await b.js(`[...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes('SAMPLE, EMPLOYEE')).textContent`);
    const t = await card();
    if (picture) {
      const clip = await b.js(`(() => { const r = ${CARD}.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, scale: 1 }; })()`);
      const r = await b.cmd('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      fs.writeFileSync(picture, Buffer.from(r.result.data, 'base64'));
    }
    for (const label of ['Civil Status', 'TIN', 'GSIS Policy', 'Status', 'Entrance of Duty', 'Office']) check(`removed: ${label}`, !new RegExp(`\\b${label}\\b`, 'i').test(t), t);
    check('removed: their values', !/WIDOWED|111222333|444555666|PERMANENT|SAMPLEOFC|Aug 30/i.test(t), t);
    check('still there: name, ID and position', t.includes('SAMPLE, EMPLOYEE') && t.toUpperCase().includes(`${emp.id} • SAMPLE POSITION`.toUpperCase()), t);
    check('still there: VL and SL credits', t.includes('12.345') && t.includes('23.456'), t);
    check('still there: privilege credits', ['special', 'force', 'wellness'].every(x => t.toLowerCase().includes(x)), t);
    check('still there: the buttons', ['Encode Leave Application', 'Deduct For Tardy', 'Monetize VL / SL'].every(x => t.includes(x)) && await b.js(`${CARD}.querySelectorAll('button').length`) === 6, t);
    check('employee list still shows Office and Status', /SAMPLEOFC/.test(row) && /PERMANENT/i.test(row), row);

    await b.js(`${CARD}.querySelector('button[title="Edit Profile"]').click(); true`); await sleep(700);
    const values = await b.js(`JSON.stringify([...document.querySelectorAll('.modal-content input, .modal-content select')].map(e => e.value))`);
    check('Edit Profile still has all six', ['WIDOWED', '111222333', '444555666', 'PERMANENT', 'SAMPLEOFC', '2022-08-30'].every(v => values.toUpperCase().includes(v)), values);

    await b.go(`#/employees/${encodeURIComponent(E)}/leave-card`); await sleep(1500);
    const report = await b.text('.report-info-grid');
    check('Leave Card Report still shows all six', ['WIDOWED', '111222333', '444555666', 'PERMANENT', 'SAMPLEOFC', await b.js(`new Date('2022-08-30T00:00').toLocaleDateString()`)].every(v => report.toUpperCase().includes(v)) && /Civil Status.*GSIS POLICY NO\..*Entrance of Duty.*TIN.*Status.*Office/.test(report), report);
    check('no browser errors', b.errors.length === 0, b.errors);
  } finally { b.close(); }
});
