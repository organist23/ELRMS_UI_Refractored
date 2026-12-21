import React, { useState, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2, Search, X } from 'lucide-react';
import api from '../../utils/api';
import { useNotification } from '../../context/NotificationContext';
import './holidays.css';

// Settings > Holidays: days that are not counted as leave (server/routes/holidays.js).
// Changing this list never changes a leave or a balance; the leaves to look at are only listed.

const showDate = (iso, options = { weekday: 'short', month: 'short', day: 'numeric' }) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', options);
};
const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;

const Holidays = () => {
  const { showToast, confirm } = useNotification();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [holidays, setHolidays] = useState(null); // null while loading
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ date: '', name: '' });
  const [busy, setBusy] = useState(false);
  const [affected, setAffected] = useState(null); // { date, name, leaves, unreadable }
  const latest = useRef(0); // only the last request may fill the list (fast year changes)

  const load = async (y = year) => {
    const ticket = ++latest.current;
    try {
      const { data } = await api.get('/holidays', { params: { year: y } });
      if (ticket !== latest.current) return;
      setHolidays(data.holidays);
      setLoadError('');
    } catch (err) {
      if (ticket !== latest.current) return;
      setHolidays([]);
      setLoadError(err.response?.data?.error || 'Could not load the holidays.');
    }
  };

  useEffect(() => { setHolidays(null); setAffected(null); load(year); }, [year]);

  const checkLeaves = async (date, name, quiet = false) => {
    try {
      const { data } = await api.get('/holidays/affected', { params: { date } });
      setAffected({ date, name, leaves: data.leaves, unreadable: data.unreadable || [] });
    } catch (err) {
      setAffected(null);
      if (!quiet) showToast(err.response?.data?.error || 'Could not check the leaves.', 'error');
    }
  };

  // Save, then reload the list and show the leaves whose number of days no longer matches
  const run = async (action, message, { date, name }) => {
    if (busy) return false;
    setBusy(true);
    try {
      await action();
      showToast(message, 'success');
      const y = Number(date.slice(0, 4));
      if (y !== year) setYear(y); else await load(y);
      await checkLeaves(date, name, true);
      return true;
    } catch (err) {
      showToast(err.response?.data?.error || 'The holiday could not be saved.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    const h = { date: form.date, name: form.name.trim() };
    if (await run(() => api.post('/holidays', h), `${h.name} added.`, h)) setForm({ date: '', name: '' });
  };

  const toggle = (h) => run(
    () => api.put('/holidays/automatic', { date: h.date, active: !h.active }),
    h.active ? `${h.name} turned off for ${year}.` : `${h.name} turned on for ${year}.`, h);

  const remove = async (h) => {
    if (!(await confirm('Remove Holiday', `Remove ${h.name} (${showDate(h.date)}, ${year})? Leaves on that day will count it as a leave day again. Saved leaves are not changed.`))) return;
    run(() => api.delete(`/holidays/${h.id}`), `${h.name} removed.`, h);
  };

  return (
    <div className="settings-section animate-fade-in">
      <header className="section-header">
        <h2>Holidays</h2>
        <p>Days that are not counted as leave. Maternity Leave still counts them, because it runs in calendar days.</p>
      </header>

      <form className="settings-group hol-form" onSubmit={add}>
        <h4 className="group-title">Add a holiday</h4>
        <div className="hol-fields">
          <div>
            <label className="label" htmlFor="hol-date">Date</label>
            <input id="hol-date" type="date" className="input-field" required min="2000-01-01" max="2100-12-31"
              value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="hol-name">Name</label>
            <input id="hol-name" type="text" className="input-field" required maxLength={100} placeholder="e.g. Eid'l Fitr, Town Fiesta"
              value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
          </div>
          <button type="submit" className="btn-minimal" disabled={busy || !form.date || !form.name.trim()}>
            <Plus size={16} /><span>Add</span>
          </button>
        </div>
        <p className="hol-hint">Add the holidays announced by proclamation (Eid'l Fitr, Eid'l Adha, Chinese New Year, Black Saturday, extra or moved days) and local holidays. Whole days only.</p>
      </form>

      {affected && (
        <section className="settings-group hol-affected" aria-live="polite">
          <div className="hol-bar">
            <h4 className="group-title">Leaves to check: {affected.name}, {showDate(affected.date)}</h4>
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setAffected(null)}><X size={16} /></button>
          </div>
          {affected.leaves.length === 0 ? (
            <p className="hol-hint">{affected.unreadable.length ? 'No other saved leave needs a correction for this date.' : 'No saved leave needs a correction for this date.'}</p>
          ) : (
            <>
              <p className="hol-hint">Nothing was changed. Open the Approval Queue and use Edit to correct a leave; a leave in a closed month needs a Manual Balance Adjustment.</p>
              <ul className="hol-list">
                {affected.leaves.map(l => (
                  <li key={l.id}>
                    <div className="hol-main">
                      <strong>{l.full_name}</strong>
                      <span>{l.leave_type} · {l.inclusive_dates} · {l.status}{l.is_closed ? ' · Closed month' : ''}</span>
                    </div>
                    <span className="hol-count">Saved as {plural(l.num_days)}, should be {plural(l.correct_days)}{l.correct_days === 0 && !l.is_closed ? '. Use Edit > Cancel This Leave' : ''}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {affected.unreadable.length > 0 && (
            <>
              <p className="hol-hint hol-unread">Could not be checked, because the dates cannot be read (for example, no month). Please look at them yourself:</p>
              <ul className="hol-list">
                {affected.unreadable.map(l => (
                  <li key={l.id}>
                    <div className="hol-main">
                      <strong>{l.full_name}</strong>
                      <span>{l.leave_type} · {l.inclusive_dates || 'no dates'} · {l.status}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="settings-group">
        <div className="hol-bar">
          <h4 className="group-title">Holidays in {year}</h4>
          <div className="hol-year">
            <button type="button" className="icon-btn" aria-label="Previous year" disabled={year <= 2000} onClick={() => setYear(year - 1)}><ChevronLeft size={18} /></button>
            <strong>{year}</strong>
            <button type="button" className="icon-btn" aria-label="Next year" disabled={year >= 2100} onClick={() => setYear(year + 1)}><ChevronRight size={18} /></button>
          </div>
        </div>
        {loadError && <p role="alert" className="hol-error">{loadError}</p>}
        {holidays === null ? <p className="hol-hint">Loading...</p> : (
          <ul className="hol-list">
            {holidays.map(h => (
              <li key={h.date} className={h.active ? '' : 'hol-off'} data-date={h.date}>
                <span className="hol-date">{showDate(h.date)}</span>
                <div className="hol-main">
                  <strong>{h.name}</strong>
                  <span>{h.source === 'ADDED' ? 'Added' : h.active ? 'Automatic' : `Automatic, turned off for ${year}`}</span>
                </div>
                <button type="button" className="hol-link" onClick={() => checkLeaves(h.date, h.name)}><Search size={14} /> Check leaves</button>
                {h.source === 'ADDED'
                  ? <button type="button" className="hol-link hol-danger" disabled={busy} onClick={() => remove(h)}><Trash2 size={14} /> Remove</button>
                  : <button type="button" className="hol-link" disabled={busy} onClick={() => toggle(h)}>{h.active ? 'Turn off' : 'Turn on'}</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default Holidays;
