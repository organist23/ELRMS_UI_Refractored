import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Users, X, ArrowRight, Info, RefreshCw } from 'lucide-react';
import api from '../../utils/api';
import Pagination from '../Pagination';
import {
  buildLeaveIndex, summarizePeriod, periodRange, shiftAnchor, periodLabel, compactDays, formatDay, relativeDay, toISO,
} from './leaveCalendar';
import './leaveInsights.css';

// Dashboard: "Who's on leave" — who is on APPROVED leave in a chosen day / week / month, by office,
// and when each person is expected back. READ-ONLY: it only uses two existing GET endpoints
// (/api/leaves/history and /api/employees) and never writes anything.

const MODES = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
];
const NOUN = { day: 'day', week: 'week', month: 'month' };
const short = (t) => ({
  'Vacation Leave': 'VL', 'Sick Leave': 'SL', 'Force Leave': 'FL', 'Special Leave': 'SPL',
  'Wellness Leave': 'WL', 'Solo Parent Leave': 'Solo Parent', 'Maternity Leave': 'Maternity',
  'Paternity Leave': 'Paternity', 'Special Benefits for Women': 'SBW',
}[t] || t);

const PAGE_SIZE = 10; // people per list page
const OFFICE_PAGE_SIZE = 8; // office bars per chart page
const CACHE_MS = 5 * 60 * 1000; // reuse loaded data for 5 minutes (returning to the Dashboard is instant)

// In-memory cache for this browser session only (nothing is stored on disk or on the server).
let cache = null; // { at, apps, employees, holidays }
let inflight = null; // one shared request at a time (no duplicate downloads)

// Active holidays of last year, this year and next year. The section still works without them.
const fetchHolidays = async () => {
  const year = new Date().getFullYear();
  try {
    const lists = await Promise.all([year - 1, year, year + 1].map(y => api.get('/holidays', { params: { year: y } })));
    return lists.flatMap(r => r.data.holidays).filter(h => h.active).map(h => h.date);
  } catch {
    return null;
  }
};

const fetchLeaveData = () => {
  if (!inflight) {
    inflight = (async () => {
      const [hist, emps, holidays] = await Promise.all([
        api.get('/leaves/history', { params: { page: 1, limit: 100000 } }),
        api.get('/employees', { params: { page: 1, limit: 100000, include_inactive: true } }),
        fetchHolidays(),
      ]);
      cache = { at: Date.now(), apps: hist.data.data || [], employees: emps.data.data || [], holidays };
      return cache;
    })().finally(() => { inflight = null; });
  }
  return inflight;
};

const LeaveInsights = () => {
  const navigate = useNavigate();
  const fresh = cache && Date.now() - cache.at < CACHE_MS ? cache : null;
  const [state, setState] = useState(() => (fresh
    ? { loading: false, refreshing: false, error: null, ...fresh }
    : { loading: true, refreshing: false, error: null, apps: [], employees: [], holidays: null, at: null }));
  const [mode, setMode] = useState('day');
  const [anchor, setAnchor] = useState(() => new Date());
  const [listOpen, setListOpen] = useState(false);
  const [office, setOffice] = useState(null); // office filter from the chart
  const [listPage, setListPage] = useState(1);
  const [officePage, setOfficePage] = useState(1);

  const load = async (alive = { current: true }) => {
    setState(s => ({ ...s, refreshing: !s.loading, error: null }));
    try {
      const data = await fetchLeaveData();
      if (alive.current) setState({ loading: false, refreshing: false, error: null, ...data });
    } catch (err) {
      if (alive.current) setState(s => ({ ...s, loading: false, refreshing: false, error: 'Could not load leave data.' }));
    }
  };

  useEffect(() => {
    const alive = { current: true };
    if (!fresh) load(alive); // cached data younger than 5 minutes is shown without a new request
    return () => { alive.current = false; };
  }, []);

  // a new period or office filter always starts the list on page 1
  useEffect(() => { setListPage(1); }, [mode, anchor, office]);
  // a new period starts the office chart on page 1 (picking an office keeps the chart page)
  useEffect(() => { setOfficePage(1); }, [mode, anchor]);

  const index = useMemo(() => {
    const byId = new Map(state.employees.map(e => [e.id, e]));
    return buildLeaveIndex(state.apps, byId, new Set(state.holidays || []));
  }, [state.apps, state.employees, state.holidays]);

  const summary = useMemo(() => summarizePeriod(index, mode, anchor), [index, mode, anchor]);
  const isCurrent = toISO(periodRange(mode, new Date()).start) === toISO(summary.start);
  const people = office ? summary.people.filter(p => ((p.employee.office || '').trim() || 'No office') === office) : summary.people;
  const totalListPages = Math.max(1, Math.ceil(people.length / PAGE_SIZE));
  const page = Math.min(listPage, totalListPages);
  const firstRow = (page - 1) * PAGE_SIZE;
  const pageRows = people.slice(firstRow, firstRow + PAGE_SIZE);
  const maxOffice = summary.byOffice[0]?.count || 1;
  const totalOfficePages = Math.max(1, Math.ceil(summary.byOffice.length / OFFICE_PAGE_SIZE));
  const oPage = Math.min(officePage, totalOfficePages);
  const firstOffice = (oPage - 1) * OFFICE_PAGE_SIZE;
  const officeRows = summary.byOffice.slice(firstOffice, firstOffice + OFFICE_PAGE_SIZE);
  const label = periodLabel(mode, anchor);

  const changeMode = (m) => { setMode(m); setOffice(null); };
  const move = (step) => { setAnchor(a => shiftAnchor(mode, a, step)); setOffice(null); };
  const goToday = () => { setAnchor(new Date()); setOffice(null); };
  const pickOffice = (o) => { setOffice(cur => (cur === o ? null : o)); setListOpen(true); };

  // Same hand-off as "Back to Employees": the Employees page opens with this person selected.
  const openEmployee = (emp) => navigate('/employees', {
    state: { restoreEmployeesView: { selectedEmp: emp, page: 1, search: emp.id } },
  });

  return (
    <section className="premium-card li" aria-labelledby="li-title">
      <div className="li-head">
        <div className="li-heading">
          <span className="li-icon" aria-hidden="true"><CalendarDays size={18} /></span>
          <div>
            <h3 id="li-title" className="li-title">Who's on leave</h3>
            <p className="li-sub">Approved leaves · expected return on the next Mon–Sat working day</p>
          </div>
        </div>

        <div className="li-controls">
          <div className="li-seg" role="group" aria-label="Period">
            {MODES.map(m => (
              <button key={m.key} type="button" className={mode === m.key ? 'is-on' : ''} aria-pressed={mode === m.key} onClick={() => changeMode(m.key)}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="li-nav">
            <button type="button" className="li-arrow" onClick={() => move(-1)} aria-label={`Previous ${NOUN[mode]}`}><ChevronLeft size={16} /></button>
            <span className="li-period" aria-live="polite">{label}</span>
            <button type="button" className="li-arrow" onClick={() => move(1)} aria-label={`Next ${NOUN[mode]}`}><ChevronRight size={16} /></button>
          </div>
          <button type="button" className="li-today" onClick={goToday} disabled={isCurrent}>Today</button>
        </div>
      </div>

      {state.loading ? (
        <div className="li-body"><div className="li-skel" /><div className="li-skel" /></div>
      ) : state.error ? (
        <p className="li-empty" role="alert">{state.error}</p>
      ) : (
        <>
          <div className="li-body">
            {/* the number: click to see who */}
            <button
              type="button"
              className={`li-stat${listOpen ? ' is-open' : ''}`}
              onClick={() => setListOpen(o => !o)}
              aria-expanded={listOpen}
              aria-controls="li-list"
            >
              <span className="li-stat-icon" aria-hidden="true"><Users size={20} /></span>
              <span className="li-stat-text">
                <span className="li-stat-label">People on leave</span>
                <span className="li-stat-num">{summary.people.length}</span>
                <span className="li-stat-hint">{listOpen ? 'Hide list' : 'View list'} <ArrowRight size={12} aria-hidden="true" /></span>
              </span>
            </button>

            {/* by office */}
            <div className="li-chart">
              <div className="li-chart-head">
                <span className="li-chart-title">By office</span>
                {office && <button type="button" className="li-chip-btn" onClick={() => setOffice(null)}>{office} <X size={12} aria-label="Clear office filter" /></button>}
              </div>
              {summary.byOffice.length === 0 ? (
                <p className="li-chart-empty">No one is on approved leave in this {NOUN[mode]}.</p>
              ) : (
                <ul className="li-bars">
                  {officeRows.map(o => (
                    <li key={o.office}>
                      <button
                        type="button"
                        className={`li-bar${office === o.office ? ' is-on' : ''}${office && office !== o.office ? ' is-dim' : ''}`}
                        onClick={() => pickOffice(o.office)}
                        aria-pressed={office === o.office}
                        title={`${o.count} from ${o.office} — show them`}
                      >
                        <span className="li-bar-name">{o.office}</span>
                        <span className="li-bar-track" aria-hidden="true"><span className="li-bar-fill" style={{ width: `${(o.count / maxOffice) * 100}%` }} /></span>
                        <span className="li-bar-count">{o.count}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {totalOfficePages > 1 && (
                <div className="li-office-pager">
                  <Pagination page={oPage} totalPages={totalOfficePages} loading={false} setPage={setOfficePage}>
                    Offices {firstOffice + 1}–{firstOffice + officeRows.length} of {summary.byOffice.length}
                  </Pagination>
                </div>
              )}
            </div>
          </div>

          {/* who: opens from the number or an office bar */}
          {listOpen && (
            <div id="li-list" className="li-list">
              <div className="li-list-head">
                <span>{people.length} {people.length === 1 ? 'person' : 'people'}{office ? ` from ${office}` : ''} · {label}</span>
                <button type="button" className="li-close" onClick={() => setListOpen(false)} aria-label="Close list"><X size={16} /></button>
              </div>
              {people.length === 0 ? (
                <p className="li-empty">No one is on approved leave in this {NOUN[mode]}.</p>
              ) : (
                <div className="li-table-wrap">
                  <table className="li-table">
                    <thead>
                      <tr><th>Employee</th><th>Office</th><th>Leave</th><th>Leave days</th><th>Expected back</th></tr>
                    </thead>
                    <tbody>
                      {pageRows.map(p => (
                        <tr key={p.employee.id}>
                          <td>
                            <button type="button" className="li-name" onClick={() => openEmployee(p.employee)} title="Open in Employees">
                              {p.employee.full_name}
                            </button>
                            <span className="li-eid">{p.employee.id}{p.employee.is_active === 0 ? ' · inactive' : ''}</span>
                          </td>
                          <td className="li-muted">{p.employee.office || '—'}</td>
                          <td>{p.types.map(t => <span key={t} className="li-type" title={t}>{short(t)}</span>)}</td>
                          <td>
                            <span className="li-days">{compactDays(p.days)}</span>
                            <span className="li-muted li-small">{p.dayCount} {p.dayCount === 1 ? 'day' : 'days'}</span>
                          </td>
                          <td>
                            <span className="li-back">{formatDay(p.backOn)}</span>
                            <span className="li-muted li-small">{relativeDay(p.backOn)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {people.length > PAGE_SIZE && (
                <div className="li-pager">
                  <Pagination page={page} totalPages={totalListPages} loading={false} setPage={setListPage}>
                    Showing {firstRow + 1}–{firstRow + pageRows.length} of {people.length}
                  </Pagination>
                </div>
              )}
            </div>
          )}

          <div className="li-note">
            <Info size={12} aria-hidden="true" />
            <span>
              Based on {index.used} approved leave {index.used === 1 ? 'record' : 'records'}
              {index.unreadable > 0 ? `; ${index.unreadable} could not be read and are not shown` : ''}. {state.holidays ? 'Holidays in Settings are not leave days or return days.' : 'The holidays could not be loaded, so a return date may fall on a holiday.'}
              {state.at ? ` Updated ${new Date(state.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : ''}
            </span>
            <button type="button" className="li-refresh" onClick={() => load()} disabled={state.refreshing}>
              <RefreshCw size={12} aria-hidden="true" className={state.refreshing ? 'li-spin' : ''} />
              {state.refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </>
      )}
    </section>
  );
};

export default LeaveInsights;
