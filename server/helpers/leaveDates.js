// Which calendar days does a leave cover? READ-ONLY helper: nothing here writes data or changes a balance.
//
// Most stored leaves have only the typed "inclusive dates" text (e.g. "DECEMBER 18, 28-29"), so the days are
// read from that text, with the same rules as the dashboard (client/src/components/dashboard/leaveCalendar.js).
// Also understood here: "DEC 28 - JAN 2" (the text the form writes for a range over two months), a typed
// year and notes such as "(3 DAYS)" or "AM". Other words or numbers make the text unreadable; they are never guessed.
// date_from / date_to are used when the text cannot be read.
// Days are 'YYYY-MM-DD' strings; the arithmetic is in UTC, so a timezone can never shift a day.

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const IGNORED_WORDS = /^(AND|MON|TUES?|WED|THU|THURS?|FRI|SAT|SUN|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)$/;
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

// Number of letters to change, add or remove to turn a into b
function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        row = next;
    }
    return row[b.length];
}

// 'DEC', 'SEPT', 'DECEMBER' or a small typo such as 'SEPETEMBER' or 'DCEMBER' -> 0-11, else -1
function monthOf(word) {
    const w = word.toUpperCase();
    if (w.length < 3) return -1;
    const exact = MONTHS.findIndex(m => m.startsWith(w));
    if (exact !== -1) return exact;
    // short names such as 'JULLY': the same first three letters and one mistake
    return MONTHS.findIndex(m => (m.length > 5 ? distance(w, m) <= 2 : m.slice(0, 3) === w.slice(0, 3) && distance(w, m) <= 1));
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

const NOTES = /\b(?:\d+(?:\.\d+)?|half|whole|one)[\s-]*(?:(?:working|calendar)\s*)?days?\b|\b[ap]\.?m\b\.?/gi; // "(3 DAYS)", "AM"
const MAX_SHORT_WRAP = 15; // "JANUARY 30-2" is 4 days; "JUNE 16-14" would be 29, so it is a typing mistake
const MAX_WRAP = 183; // the same for "JUNE 16 - MAY 14" without a year

// Splits the text into parts { m1, d1, y1, m2, d2, y2 } (a year is null when it was not typed). Null when any
// piece of it is not understood: guessing could count or compare a day that was never requested.
function readParts(text) {
    if (!text) return null;
    const src = String(text).replace(/[\u2012-\u2015]/g, '-')
        .replace(NOTES, ' ')
        .replace(/\b(to|thru|through|until)\b/gi, '-');
    if (/\d[.:]\d/.test(src) || /(^|\D)(\d{3}|\d{5,})(?!\d)/.test(src)) return null;
    // 1-5: "28[, 2026] - JAN 2[, 2027]"   6: year   7: word   8-9: "28-29"   10: "18"
    const re = /(\d{1,2})(?:\s*,?\s*(\d{4}))?\s*-\s*([A-Za-z]{3,})\.?\s*(\d{1,2})(?!\d)(?:\s*,?\s*(\d{4}))?|(\d{4})|([A-Za-z]+)\.?|(\d{1,2})\s*-\s*(\d{1,2})(?!\d)|(\d{1,2})/g;
    const onlySpacing = (t) => /^[\s,;&/().=]*$/.test(t); // a dash left over is a range that was not understood
    const parts = [];
    let month = null;
    let lastDay = 0; // of the current month: "DEC 24-31, 1-2" goes back, so its second month is missing
    let leading = null; // a year typed before the first month
    let last = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
        if (!onlySpacing(src.slice(last, m.index))) return null;
        last = re.lastIndex;
        if (m[1]) {
            const m2 = monthOf(m[3]);
            if (month === null || m2 === -1 || Number(m[1]) < lastDay) return null;
            const y2 = m[5] ? Number(m[5]) : null;
            parts.push({ m1: month, d1: Number(m[1]), y1: m[2] ? Number(m[2]) : (y2 !== null && month > m2 ? y2 - 1 : y2), m2, d2: Number(m[4]), y2 });
            month = m2;
            lastDay = Number(m[4]);
        } else if (m[6]) {
            // a year belongs to the dates typed before it ("DEC 28-29, JAN 4, 2027")
            if (!parts.length) leading = Number(m[6]);
            for (let i = parts.length - 1; i >= 0 && parts[i].y1 === null; i--) {
                parts[i].y1 = Number(m[6]) - (parts[i].m1 > month ? 1 : 0);
            }
        } else if (m[7]) {
            if (IGNORED_WORDS.test(m[7].toUpperCase())) continue;
            month = monthOf(m[7]);
            if (month === -1) return null; // a word that is not a month
            lastDay = 0;
        } else {
            if (month === null) return null; // a day number before any month name
            const d1 = Number(m[8] || m[10]);
            const d2 = Number(m[9] || m[10]);
            if (d1 < lastDay) return null;
            if (d2 < d1 && 32 - d1 + d2 > MAX_SHORT_WRAP) return null;
            const m2 = d2 < d1 ? (month + 1) % 12 : month; // "JANUARY 30-2" runs into the next month
            parts.push({ m1: month, d1, y1: null, m2, d2, y2: null });
            month = m2;
            lastDay = d2;
        }
    }
    if (!onlySpacing(src.slice(last)) || !parts.length) return null;
    if (leading !== null && parts[0].y1 === null) parts[0].y1 = leading;
    return parts;
}

// "DECEMBER 18, 28-29" -> ['2026-12-18', ...], or null when it cannot be read
function parseInclusiveDates(text, { appliedAt, dateFrom = null, dateTo = null }) {
    let ref = dateFrom || appliedAt;
    const parts = ref ? readParts(text) : null;
    if (!parts) return null;
    const days = new Set();
    for (const p of parts) {
        const y1 = p.y1 ?? yearFor(p.m1, ref, dateFrom, dateTo);
        const y2 = p.y2 ?? (p.m2 < p.m1 ? y1 + 1 : y1);
        const a = iso(y1, p.m1, p.d1);
        const b = iso(y2, p.m2, p.d2);
        if (!isRealDay(a) || !isRealDay(b)) return null;
        const range = rangeDays(a, b);
        if (!range || (p.y2 === null && p.m2 < p.m1 && range.length > MAX_WRAP)) return null;
        range.forEach(d => days.add(d));
        ref = b; // the next month in the list is close to this one
    }
    return [...days].sort();
}

// A month typed without a year, 4 to 8 months away from the date before it (the first one: from Date From or
// the filing month): it could be the last or the next one. Date From and Date To around it make it clear.
function yearIsUnclear(leave) {
    const from = dayText(leave.date_from);
    const to = dayText(leave.date_to);
    const ref = from || dayText(leave.applied_at);
    const parts = readParts(leave.inclusive_dates);
    if (!ref || !parts) return false;
    const inRange = (month) => !!from && !!to && rangeDays(from, to)?.some(d => Number(d.slice(5, 7)) === month + 1);
    let before = Number(ref.slice(5, 7)) - 1;
    for (const p of parts) {
        const gap = Math.abs(p.m1 - before);
        if (p.y1 === null && gap >= 4 && gap <= 8 && !inRange(p.m1)) return true;
        before = p.m2;
    }
    return false;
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

module.exports = { CALENDAR_DAY_LEAVES, isRealDay, dayText, parseInclusiveDates, yearIsUnclear, coveredDays, splitLeaveDays };
