// Holidays: days that are not counted as leave.
//
// Automatic (worked out for any year, no internet): the national holidays with a fixed date or a fixed rule.
// Everything that depends on a yearly proclamation (Eid'l Fitr, Eid'l Adha, Chinese New Year, Black Saturday,
// extra or moved holidays) and local holidays are added by the admin in Settings > Holidays.
//
// Table `holidays` keeps only the admin's changes:
//   kind 'ADDED' : an extra holiday on that date
//   kind 'OFF'   : the automatic holiday on that date does not apply (e.g. moved by proclamation)
const db = require('../db');

const FIXED = [
    ['01-01', "New Year's Day"],
    ['04-09', 'Araw ng Kagitingan'],
    ['05-01', 'Labor Day'],
    ['06-12', 'Independence Day'],
    ['08-21', 'Ninoy Aquino Day'],
    ['11-01', "All Saints' Day"],
    ['11-30', 'Bonifacio Day'],
    ['12-08', 'Feast of the Immaculate Conception'],
    ['12-25', 'Christmas Day'],
    ['12-30', 'Rizal Day'],
    ['12-31', 'Last Day of the Year'],
];

const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const DAY_MS = 86400000;

// Easter Sunday (Gregorian calendar, Meeus/Jones/Butcher), as a UTC timestamp
function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const n = h + l - 7 * m + 114;
    return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

// [{ date, name }] sorted by date
function automaticHolidays(year) {
    const sunday = easter(year);
    const aug31 = Date.UTC(year, 7, 31);
    const lastMondayOfAugust = aug31 - ((new Date(aug31).getUTCDay() + 6) % 7) * DAY_MS;
    return [
        ...FIXED.map(([md, name]) => ({ date: `${year}-${md}`, name })),
        { date: dayOf(sunday - 3 * DAY_MS), name: 'Maundy Thursday' },
        { date: dayOf(sunday - 2 * DAY_MS), name: 'Good Friday' },
        { date: dayOf(lastMondayOfAugust), name: 'National Heroes Day' },
    ].sort((x, y) => x.date.localeCompare(y.date));
}
const automaticOn = (date) => automaticHolidays(Number(date.slice(0, 4))).find(h => h.date === date) || null;

// New table only, created once if missing. Always on the pool, never inside a caller's transaction.
let ready = null;
function ensureTable() {
    if (!ready) {
        ready = (async () => {
            const [rows] = await db.execute(
                "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'holidays'"
            );
            if (rows[0].n > 0) return;
            await db.execute(`CREATE TABLE IF NOT EXISTS holidays (
                id INT AUTO_INCREMENT PRIMARY KEY,
                holiday_date DATE NOT NULL,
                name VARCHAR(100) NOT NULL,
                kind VARCHAR(10) NOT NULL,
                created_by VARCHAR(50) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY holiday_date (holiday_date)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
            console.log('[Holidays] Created table holidays');
        })().catch((err) => { ready = null; throw err; }); // try again on the next request
    }
    return ready;
}

// Holidays of one year for Settings: [{ date, name, source: 'AUTO' | 'ADDED', active, id }]
async function listHolidays(year) {
    await ensureTable();
    const [rows] = await db.execute(
        "SELECT id, DATE_FORMAT(holiday_date, '%Y-%m-%d') AS date, name, kind FROM holidays WHERE holiday_date BETWEEN ? AND ?",
        [`${year}-01-01`, `${year}-12-31`]
    );
    const off = new Set(rows.filter(r => r.kind === 'OFF').map(r => r.date));
    const list = automaticHolidays(year).map(h => ({ ...h, source: 'AUTO', active: !off.has(h.date), id: null }));
    for (const r of rows) {
        if (r.kind === 'ADDED') list.push({ date: r.date, name: r.name, source: 'ADDED', active: true, id: r.id });
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
}

// Map('YYYY-MM-DD' -> name) of the holidays in effect in the years of the given days
async function holidayMap(days) {
    const map = new Map();
    for (const year of new Set(days.map(d => Number(d.slice(0, 4))))) {
        for (const h of await listHolidays(year)) if (h.active) map.set(h.date, h.name);
    }
    return map;
}

module.exports = { automaticHolidays, automaticOn, ensureTable, listHolidays, holidayMap };
