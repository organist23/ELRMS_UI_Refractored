// Leave calendar helpers for the Dashboard "Who's on leave" section. READ-ONLY / display only.
// Works out the actual leave days of an approved application from its "inclusive dates" text
// (e.g. "DECEMBER 18, 28-29", "MAY 22,25,26-27", "AUG 3-4, SEPTEMBER 1"), which has no year:
// the year comes from the filing date (applied_at). Falls back to date_from/date_to when the text
// cannot be read. Nothing here writes data or changes any balance.
//
// Day rules follow the app's existing leave-day count (utils/leaveDays.js): Sundays are not
// leave days, except for calendar-day leaves (Maternity). Working days for the return date: Mon-Sat.
// `holidays` is a Set of 'YYYY-MM-DD' (Settings > Holidays): not leave days (except Maternity), not return days.

import { CALENDAR_DAY_LEAVES } from '../../utils/leaveDays';
import { coveredDays } from '../../utils/leaveDateText';

export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- local-date helpers (no timezone surprises: everything is local Y-M-D) ----------
const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const isSunday = (d) => d.getDay() === 0;
const isDayOff = (d, holidays) => isSunday(d) || holidays.has(toISO(d));

// All leave days of one application, as sorted unique ISO strings. ok=false when unreadable.
export function leaveDaysOf(app, holidays = new Set()) {
  const calendarDays = CALENDAR_DAY_LEAVES.includes(app.leave_type);
  const days = coveredDays(app);
  if (!days) return { ok: false, days: [] };
  const all = days.filter(d => calendarDays || !isSunday(fromISO(d)));
  const iso = calendarDays ? all : all.filter(d => !holidays.has(d));
  return { ok: all.length > 0, days: iso }; // readable, even when every day is a holiday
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
export function buildLeaveIndex(apps, employeesById, holidays = new Set()) {
  const byEmployee = new Map(); // id -> { employee, days: Map(iso -> Set(leave_type)) }
  let used = 0;
  let unreadable = 0;
  for (const app of apps) {
    if (app.status !== 'Approved') continue;
    const { ok, days } = leaveDaysOf(app, holidays);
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
  return { byEmployee, used, unreadable, holidays };
}

// Last day of the continuous leave that contains `iso` (follows the leave across Sundays, holidays and
// into the next period), and the expected return day: the next Mon-Sat working day after it.
function leaveBlockEnd(iso, dayMap, holidays) {
  let end = fromISO(iso);
  for (;;) {
    let n = addDays(end, 1);
    while (isDayOff(n, holidays) && !dayMap.has(toISO(n))) n = addDays(n, 1);
    if (dayMap.has(toISO(n))) end = n; else break;
  }
  return end;
}
const nextWorkingDay = (d, holidays) => { let n = addDays(d, 1); while (isDayOff(n, holidays)) n = addDays(n, 1); return n; };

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
    const until = leaveBlockEnd(inPeriod[inPeriod.length - 1], days, index.holidays);
    const back = nextWorkingDay(until, index.holidays);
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
