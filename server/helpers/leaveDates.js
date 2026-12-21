// Which calendar days does a leave cover? READ-ONLY helper: nothing here writes data or changes a balance.
//
// Most stored leaves have only the typed "inclusive dates" text (e.g. "DECEMBER 18, 28-29"), so the days are
// read from that text, with the same rules as the dashboard (client/src/components/dashboard/leaveCalendar.js).
// Also understood here: "DEC 28 - JAN 2" (the text the form writes for a range over two months) and a typed
// year. date_from / date_to are used when the text cannot be read.
// Days are 'YYYY-MM-DD' strings; the arithmetic is in UTC, so a timezone can never shift a day.

const MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAY_MS = 86400000;
const MAX_RANGE_DAYS = 366;

// Counted in calendar days: Sundays and holidays are included (same list as client/src/utils/leaveDays.js)
const CALENDAR_DAY_LEAVES = ['Maternity Leave'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`; // m is 0-11
const daysInMonth = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const isSunday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

// 'YYYY-MM-DD' that is a real calendar day (2026-02-30 is not)
function isRealDay(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
    return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1
        && Number(m[3]) <= daysInMonth(Number(m[1]), Number(m[2]) - 1);
}

// DATE / TIMESTAMP column (Date in server local time) or 'YYYY-MM-DD...' text -> 'YYYY-MM-DD', else null
function dayText(v) {
    if (!v) return null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : iso(v.getFullYear(), v.getMonth(), v.getDate());
    const s = String(v).slice(0, 10);
    return isRealDay(s) ? s : null;
}

function rangeDays(from, to) {
    const a = Date.parse(`${from}T00:00:00Z`);
    const b = Date.parse(`${to}T00:00:00Z`);
    if (!(b >= a) || (b - a) / DAY_MS > MAX_RANGE_DAYS) return null;
    const out = [];
    for (let t = a; t <= b; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
    return out;
}

// Year of a month typed without one. With date_from / date_to: the year that puts the month inside that
// range. Otherwise the year closest to the reference day (date_from, else the filing date): a gap of 6
// months or more means the year wraps (filed in December for January, or in January for December).
function yearFor(month, refDay, from, to) {
    const [ry, rm] = refDay.split('-').map(Number);
    if (from && to) {
        for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
            const ym = `${y}-${pad(month + 1)}`;
            if (ym >= from.slice(0, 7) && ym <= to.slice(0, 7)) return y;
        }
    }
    if (month - (rm - 1) >= 6) return ry - 1;
    if ((rm - 1) - month >= 6) return ry + 1;
    return ry;
}

// "DECEMBER 18, 28-29" -> ['2026-12-18', ...], or null when it cannot be read
function parseInclusiveDates(text, { appliedAt, dateFrom = null, dateTo = null }) {
    const refDay = dateFrom || appliedAt;
    if (!text || !refDay) return null;
    const src = String(text).replace(/[\u2012-\u2015]/g, '-').replace(/\b(to|thru|through|until)\b/gi, '-');
    // 1-5: "28[, 2026] - JAN 2[, 2027]"   6: year   7: month name   8-9: "28-29"   10: "18"
    const re = /(\d{1,2})(?:\s*,?\s*(\d{4}))?\s*-\s*([A-Za-z]{3,})\.?\s*(\d{1,2})(?!\d)(?:\s*,?\s*(\d{4}))?|(\d{4})|([A-Za-z]+)\.?|(\d{1,2})\s*-\s*(\d{1,2})(?!\d)|(\d{1,2})/g;
    const parts = []; // { m1, d1, y1, m2, d2, y2 }
    let month = null;
    let leading = null; // a year typed before the first month
    let last = 0;
    let m;
    const monthOf = (word) => MON3.indexOf(word.slice(0, 3).toUpperCase()); // tolerant of typos like SEPETEMBER
    while ((m = re.exec(src)) !== null) {
        if (src.slice(last, m.index).includes('-')) return null; // a range that was not understood
        last = re.lastIndex;
        if (m[1]) {
            const m2 = monthOf(m[3]);
            if (month === null || m2 === -1) return null;
            const y2 = m[5] ? Number(m[5]) : null;
            parts.push({ m1: month, d1: Number(m[1]), y1: m[2] ? Number(m[2]) : (y2 !== null && month > m2 ? y2 - 1 : y2), m2, d2: Number(m[4]), y2 });
            month = m2;
        } else if (m[6]) {
            // a year belongs to the dates typed before it ("DEC 28-29, JAN 4, 2027")
            const open = [];
            for (let i = parts.length - 1; i >= 0 && parts[i].y1 === null; i--) open.push(parts[i]);
            if (!open.length && !parts.length) leading = Number(m[6]);
            for (const p of open) {
                p.y1 = Number(m[6]) - (p.m1 > month ? 1 : 0);
                p.y2 = p.m2 === null ? null : Number(m[6]) - (p.m2 > month ? 1 : 0);
            }
        } else if (m[7]) {
            const idx = monthOf(m[7]);
            if (idx !== -1) month = idx; // words like "AND" are ignored
        } else {
            if (month === null) return null; // a day number before any month name
            const d1 = Number(m[8] || m[10]);
            const d2 = Number(m[9] || m[10]);
            const wraps = d2 < d1; // "JANUARY 30-2" runs into the next month
            const m2 = wraps ? (month + 1) % 12 : month;
            parts.push({ m1: month, d1, y1: null, m2, d2, y2: null });
            month = m2;
        }
    }
    if (src.slice(last).includes('-') || !parts.length) return null;

    const days = new Set();
    for (const p of parts) {
        const y1 = p.y1 ?? leading ?? yearFor(p.m1, refDay, dateFrom, dateTo);
        const y2 = p.y2 ?? (p.m2 < p.m1 ? y1 + 1 : y1);
        const a = iso(y1, p.m1, p.d1);
        const b = iso(y2, p.m2, p.d2);
        if (!isRealDay(a) || !isRealDay(b)) return null;
        const range = rangeDays(a, b);
        if (!range) return null;
        range.forEach(d => days.add(d));
    }
    return [...days].sort();
}

// Every calendar day the leave covers, Sundays and holidays included; null when it cannot be read.
// leave: { inclusive_dates, date_from, date_to, applied_at } (a leave_applications row, or a request body)
function coveredDays(leave) {
    const dateFrom = dayText(leave.date_from);
    const dateTo = dayText(leave.date_to);
    const parsed = parseInclusiveDates(leave.inclusive_dates, { appliedAt: dayText(leave.applied_at), dateFrom, dateTo });
    if (parsed) return parsed;
    return dateFrom && dateTo ? rangeDays(dateFrom, dateTo) : null;
}

// Splits covered days into the ones charged as leave and the holidays left out.
// holidays: Map('YYYY-MM-DD' -> name). A holiday on a Sunday is just a Sunday.
function splitLeaveDays(days, leaveType, holidays) {
    if (CALENDAR_DAY_LEAVES.includes(leaveType)) return { charged: [...days], holidays: [] };
    const work = days.filter(d => !isSunday(d));
    return {
        charged: work.filter(d => !holidays.has(d)),
        holidays: work.filter(d => holidays.has(d)).map(date => ({ date, name: holidays.get(date) })),
    };
}

module.exports = { CALENDAR_DAY_LEAVES, isRealDay, dayText, parseInclusiveDates, coveredDays, splitLeaveDays };
