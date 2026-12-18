// Leave calendar helpers for the Dashboard "Who's on leave" section. READ-ONLY / display only.
// Works out the actual leave days of an approved application from its "inclusive dates" text
// (e.g. "DECEMBER 18, 28-29", "MAY 22,25,26-27", "AUG 3-4, SEPTEMBER 1"), which has no year:
// the year comes from the filing date (applied_at). Falls back to date_from/date_to when the text
// cannot be read. Nothing here writes data or changes any balance.
//
// Day rules follow the app's existing leave-day count (utils/leaveDays.js): Sundays are not
// leave days, except for calendar-day leaves (Maternity). Working days for the return date: Mon-Sat.

import { CALENDAR_DAY_LEAVES } from '../../utils/leaveDays';

const MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- local-date helpers (no timezone surprises: everything is local Y-M-D) ----------
const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const isSunday = (d) => d.getDay() === 0;

// Year of a leave month, from the filing date: leaves are filed close to when they are taken
// (in the data: always the same month or one month apart), so a 6+ month gap means a year wrap
// (e.g. filed in December for a January leave, or in January for a December leave).
const yearFor = (monthIdx, applied) => {
  const ay = applied.getFullYear();
  const am = applied.getMonth();
  if (monthIdx - am >= 6) return ay - 1;
  if (am - monthIdx >= 6) return ay + 1;
  return ay;
};

// Parse the inclusive-dates text into Date objects. Returns null when it cannot be read.
export function parseInclusiveDays(text, appliedAt) {
  const applied = appliedAt ? new Date(appliedAt) : null;
  if (!text || !applied || Number.isNaN(applied.getTime())) return null;
  const re = /(\d{4})|([A-Za-z]+)\.?|(\d{1,2})\s*-\s*(\d{1,2})|(\d{1,2})/g;
  let month = null;
  let year = null;
  let explicitYear = null;
  const out = [];
  let m;
  while ((m = re.exec(String(text))) !== null) {
    if (m[1]) { explicitYear = Number(m[1]); if (month !== null) year = explicitYear; continue; }
    if (m[2]) {
      const idx = MON3.indexOf(m[2].slice(0, 3).toUpperCase()); // tolerant of typos like SEPETEMBER
      if (idx === -1) continue; // words like "AND" are ignored
      month = idx;
      year = explicitYear ?? yearFor(idx, applied);
      continue;
    }
    if (month === null) return null; // a day number before any month name
    const addRange = (from, to) => {
      for (let d = from; d <= to; d++) {
        if (d < 1 || d > daysInMonth(year, month)) return false;
        out.push(new Date(year, month, d));
      }
      return true;
    };
    if (m[3]) {
      const a = Number(m[3]);
      const b = Number(m[4]);
      if (b >= a) {
        if (!addRange(a, b)) return null;
      } else {
        // range that runs into the next month, e.g. "JANUARY 30-2"
        if (!addRange(a, daysInMonth(year, month))) return null;
        month = (month + 1) % 12;
        if (month === 0) year += 1;
        if (!addRange(1, b)) return null;
      }
    } else if (m[5]) {
      if (!addRange(Number(m[5]), Number(m[5]))) return null;
    }
  }
  return out.length ? out : null;
}

// All leave days of one application, as sorted unique ISO strings. ok=false when unreadable.
export function leaveDaysOf(app) {
  const calendarDays = CALENDAR_DAY_LEAVES.includes(app.leave_type);
  let days = parseInclusiveDays(app.inclusive_dates, app.applied_at);
  if (!days && app.date_from && app.date_to) {
    days = [];
    const end = new Date(app.date_to);
    for (let d = new Date(app.date_from); d <= end; d = addDays(d, 1)) days.push(new Date(d));
  }
  if (!days) return { ok: false, days: [] };
  const iso = [...new Set(days.filter(d => calendarDays || !isSunday(d)).map(toISO))].sort();
  return { ok: iso.length > 0, days: iso };
}

// ---------- periods (Day / Week / Month) ----------
// Week = Monday..Sunday containing the anchor (shown as Mon-Sat, the working days).
export function periodRange(mode, anchor) {
  const a = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  if (mode === 'day') return { start: a, end: a };
  if (mode === 'week') {
    const offset = (a.getDay() + 6) % 7; // Monday = 0
    const start = addDays(a, -offset);
    return { start, end: addDays(start, 6) };
  }
  return { start: new Date(a.getFullYear(), a.getMonth(), 1), end: new Date(a.getFullYear(), a.getMonth() + 1, 0) };
}

export function shiftAnchor(mode, anchor, step) {
  if (mode === 'day') return addDays(anchor, step);
  if (mode === 'week') return addDays(anchor, 7 * step);
  return new Date(anchor.getFullYear(), anchor.getMonth() + step, 1);
}

export const formatDay = (d) => `${WEEKDAYS[d.getDay()]}, ${MONTH_LABELS[d.getMonth()]} ${d.getDate()}`;

export function periodLabel(mode, anchor) {
  const { start, end } = periodRange(mode, anchor);
  if (mode === 'day') return `${formatDay(start)}, ${start.getFullYear()}`;
  if (mode === 'month') return `${MONTH_FULL[start.getMonth()]} ${start.getFullYear()}`;
  const sat = addDays(end, -1);
  const sameMonth = start.getMonth() === sat.getMonth();
  return `${MONTH_LABELS[start.getMonth()]} ${start.getDate()} – ${sameMonth ? '' : MONTH_LABELS[sat.getMonth()] + ' '}${sat.getDate()}, ${sat.getFullYear()}`;
}

// "Dec 18, 28–29" style text for a sorted list of ISO days.
export function compactDays(isoDays) {
  const parts = [];
  let lastMonth = null;
  let i = 0;
  while (i < isoDays.length) {
    let j = i;
    // a run continues over consecutive days, also across a Sunday that is not a leave day
    while (j + 1 < isoDays.length) {
      const gap = (fromISO(isoDays[j + 1]) - fromISO(isoDays[j])) / 86400000;
      const skipsSunday = gap === 2 && isSunday(addDays(fromISO(isoDays[j]), 1));
      if (gap === 1 || skipsSunday) j++; else break;
    }
    const a = fromISO(isoDays[i]);
    const b = fromISO(isoDays[j]);
    const monthPrefix = a.getMonth() !== lastMonth ? `${MONTH_LABELS[a.getMonth()]} ` : '';
    const endText = i === j ? '' : `–${b.getMonth() !== a.getMonth() ? MONTH_LABELS[b.getMonth()] + ' ' : ''}${b.getDate()}`;
    parts.push(`${monthPrefix}${a.getDate()}${endText}`);
    lastMonth = b.getMonth();
    i = j + 1;
  }
  return parts.join(', ');
}

// ---------- index + per-period summary ----------
// apps: rows from GET /api/leaves/history (approved ones are used). employeesById: id -> employee row.
export function buildLeaveIndex(apps, employeesById) {
  const byEmployee = new Map(); // id -> { employee, days: Map(iso -> Set(leave_type)) }
  let used = 0;
  let unreadable = 0;
  for (const app of apps) {
    if (app.status !== 'Approved') continue;
    const { ok, days } = leaveDaysOf(app);
    if (!ok) { unreadable++; continue; }
    used++;
    let rec = byEmployee.get(app.employee_id);
    if (!rec) {
      const employee = employeesById.get(app.employee_id) || { id: app.employee_id, full_name: app.full_name };
      rec = { employee, days: new Map() };
      byEmployee.set(app.employee_id, rec);
    }
    for (const d of days) {
      if (!rec.days.has(d)) rec.days.set(d, new Set());
      rec.days.get(d).add(app.leave_type);
    }
  }
  return { byEmployee, used, unreadable };
}

// Last day of the continuous leave that contains `iso` (follows the leave across Sundays and
// into the next period), and the expected return day: the next Mon-Sat working day after it.
function leaveBlockEnd(iso, dayMap) {
  let end = fromISO(iso);
  for (;;) {
    let n = addDays(end, 1);
    while (isSunday(n) && !dayMap.has(toISO(n))) n = addDays(n, 1);
    if (dayMap.has(toISO(n))) end = n; else break;
  }
  return end;
}
const nextWorkingDay = (d) => { let n = addDays(d, 1); while (isSunday(n)) n = addDays(n, 1); return n; };

export function summarizePeriod(index, mode, anchor) {
  const { start, end } = periodRange(mode, anchor);
  const s = toISO(start);
  const e = toISO(end);
  const people = [];
  for (const { employee, days } of index.byEmployee.values()) {
    const inPeriod = [...days.keys()].filter(d => d >= s && d <= e).sort();
    if (!inPeriod.length) continue;
    const types = new Set();
    inPeriod.forEach(d => days.get(d).forEach(t => types.add(t)));
    const until = leaveBlockEnd(inPeriod[inPeriod.length - 1], days);
    const back = nextWorkingDay(until);
    people.push({
      employee,
      days: inPeriod,
      dayCount: inPeriod.length,
      types: [...types],
      lastLeaveDay: until, // may be after the period when the leave continues
      backOn: back,
      backISO: toISO(back),
    });
  }
  people.sort((a, b) => a.backISO.localeCompare(b.backISO) || String(a.employee.full_name).localeCompare(String(b.employee.full_name)));
  const offices = new Map();
  people.forEach(p => {
    const office = (p.employee.office || '').trim() || 'No office';
    offices.set(office, (offices.get(office) || 0) + 1);
  });
  const byOffice = [...offices.entries()].map(([office, count]) => ({ office, count }))
    .sort((a, b) => b.count - a.count || a.office.localeCompare(b.office));
  return { start, end, people, byOffice };
}

// "today", "tomorrow", "in 3 days", "3 days ago" relative to today (local).
export function relativeDay(d, today = new Date()) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - t) / 86400000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}
