import React, { useState, useEffect, useRef } from 'react';
import api from '../../utils/api';
import { X, Calendar } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import { countLeaveDays, CALENDAR_DAY_LEAVES } from '../../utils/leaveDays';

const holidayDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const countOf = (n) => `${Number(n)} day${Number(n) === 1 ? '' : 's'}`;

// Edit mode (Approval Queue "Edit"): pass edit = { id, initial, onSave, onCancel }. The form opens filled with
// initial, and Save calls onSave(details) instead of filing a new leave (see utils/corrections.js).
const EncodeLeaveModal = ({ employee, onClose, onSuccess, edit = null }) => {
  const { showToast } = useNotification();
  const [leaveData, setLeaveData] = useState({
    employee_id: employee.id,
    leave_type: 'Vacation Leave',
    date_from: '',
    date_to: '',
    inclusive_dates: '',
    num_days: 1,
    reason: '',
    ...(edit?.initial || {})
  });
  const [saving, setSaving] = useState(false);
  const sending = useRef(false); // set at once, before the button is redrawn: a double click is sent only once
  const [correctionNote, setCorrectionNote] = useState('');

  // Closed month: once this month's credits are generated, a leave filed now could never be
  // approved or rejected, so the server refuses it. Ask first so the form can warn up front.
  const [filingStatus, setFilingStatus] = useState(null);
  useEffect(() => {
    if (edit) return; // an existing leave is locked by its own month, checked by the server on save
    api.get('/leaves/filing-status')
      .then(res => setFilingStatus(res.data))
      .catch(() => setFilingStatus(null)); // unknown: the server still checks on submit
  }, []);
  const filingLocked = filingStatus?.closed === true;

  // Holidays and duplicate leaves: ask the server about these dates before saving. Read-only; the same
  // rules are checked again on save (server/routes/leaveGuard.js).
  const { leave_type, inclusive_dates, date_from, date_to } = leaveData;
  const [typed, setTyped] = useState(false); // inclusive dates typed by hand (not written by the date pickers)
  const dates = JSON.stringify([leave_type, inclusive_dates, date_from, date_to]);
  const datesKey = JSON.stringify([dates, typed]);
  const savedDates = useRef(dates).current; // Edit: the leave type and dates as saved
  const sameDates = !!edit && ['inclusive_dates', 'date_from', 'date_to'].every(f => leaveData[f] === (edit.initial[f] ?? ''));
  const hasDates = !!(inclusive_dates.trim() || (date_from && date_to));
  const [dayCheck, setDayCheck] = useState(null); // { key, failed } + the answer of /leaves/day-check
  const [round, setRound] = useState(0); // asks again after a refused save
  const [confirmedKey, setConfirmedKey] = useState(null); // dates confirmed over a leave from a closed month
  const askDayCheck = async () => {
    try {
      const res = await api.post('/leaves/day-check', { employee_id: employee.id, application_id: edit?.id, leave_type, inclusive_dates, date_from, date_to, typed });
      return { ...res.data, key: datesKey };
    } catch {
      return { key: datesKey, failed: true }; // unknown: asked again on Submit, and the server checks on save
    }
  };
  useEffect(() => {
    if (!hasDates) return;
    let current = true;
    const timer = setTimeout(async () => {
      const answer = await askDayCheck();
      if (current) setDayCheck(answer);
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [datesKey, round]);
  // never the answer for earlier dates
  const checked = hasDates && dayCheck?.key === datesKey && !dayCheck.failed ? dayCheck : null;
  const holidaysLeftOut = checked?.holidays || [];
  const daysToSave = (answer) => {
    if (!answer || answer.failed || answer.correct_days === null) return leaveData.num_days;
    if (edit) {
      // An edit is counted again. While the dates are the same, a half day (such as 0.5) stays, and so do typed
      // Sundays that were counted when it was filed (unless there is a holiday, as in Encode).
      const saved = Number(edit.initial.num_days);
      const sameCounting = CALENDAR_DAY_LEAVES.includes(leave_type) === CALENDAR_DAY_LEAVES.includes(edit.initial.leave_type);
      const sundaysCounted = sameDates && sameCounting && answer.holidays.length === 0 && saved > answer.correct_days;
      const count = sundaysCounted ? answer.covered_days : answer.correct_days;
      return sameDates && !Number.isInteger(saved) ? Math.min(saved, count) : count;
    }
    if (answer.holidays.length > 0) return answer.correct_days;
    return typed ? answer.covered_days : leaveData.num_days; // typed dates are counted as typed, as before
  };
  const numDays = daysToSave(checked);
  const mayConfirm = !!checked?.can_confirm;
  const isConfirmed = (answer) => !!answer?.can_confirm && confirmedKey === datesKey;
  const confirmed = isConfirmed(checked);
  // Edit: the saved dates have no leave day at all, so the leave can only be cancelled
  const canCancel = !!edit?.onCancel && !!checked && checked.correct_days === 0 && Number(numDays) === 0 && dates === savedDates;

  const earnedLeaves = ['Vacation Leave', 'Sick Leave'];
  const privilegeLeaves = ['Special Leave', 'Force Leave', 'Wellness Leave', 'Solo Parent Leave', 'Maternity Leave', 'Paternity Leave', 'Special Benefits for Women']
    .filter(l => {
      if (employee.sex === 'Male') {
        return l !== 'Maternity Leave' && l !== 'Special Benefits for Women';
      }
      if (employee.sex === 'Female') {
        return l !== 'Paternity Leave';
      }
      return true;
    });

  // Smart Parser for non-contiguous dates
  const parseInclusiveDates = (str) => {
    if (!str) return 0;
    // Regex to find single numbers and ranges (e.g. 5, 8-10, 27)
    const matches = str.match(/(\d+-\d+|\d+)/g);
    if (!matches) return 0;

    let total = 0;
    matches.forEach(match => {
      if (match.includes('-')) {
        const [start, end] = match.split('-').map(Number);
        if (start && end && end >= start) {
          total += (end - start) + 1;
        }
      } else {
        total += 1;
      }
    });
    return total;
  };

  const handleDateChange = (field, value) => {
    const newData = { ...leaveData, [field]: value };
    const pickedRange = (field === 'date_from' || field === 'date_to') && !!newData.date_from && !!newData.date_to;
    
    // 1. If date range changes, suggest inclusive dates
    if (pickedRange) {
      const start = new Date(newData.date_from);
      const end = new Date(newData.date_to);

      // Update num_days based on range (Sundays excluded, see utils/leaveDays.js)
      newData.num_days = countLeaveDays(newData.date_from, newData.date_to, newData.leave_type);
      
      // Update string suggest
      const startMonth = start.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
      const endMonth = end.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
      
      if (startMonth === endMonth && start.getFullYear() === end.getFullYear()) {
        const startDay = start.getDate();
        const endDay = end.getDate();
        newData.inclusive_dates = startDay === endDay ? `${startMonth} ${startDay}` : `${startMonth} ${startDay}-${endDay}`;
      } else {
        const options = { month: 'short', day: 'numeric' };
        newData.inclusive_dates = `${start.toLocaleDateString('en-US', options).toUpperCase()} - ${end.toLocaleDateString('en-US', options).toUpperCase()}`;
      }
    }

    setTyped(field === 'inclusive_dates' || (typed && !pickedRange)); // a picked range leaves Sundays out

    // 2. If Inclusive Dates string is manually edited, re-calculate num_days
    if (field === 'inclusive_dates') {
      const count = parseInclusiveDates(value);
      if (count > 0) newData.num_days = count;
    }

    setLeaveData(newData);
  };

  // Switching to or from a calendar-day leave (Maternity) changes whether Sundays count
  const handleLeaveTypeChange = (leave_type) => {
    const newData = { ...leaveData, leave_type };
    const countingChanged = CALENDAR_DAY_LEAVES.includes(leave_type) !== CALENDAR_DAY_LEAVES.includes(leaveData.leave_type);
    if (countingChanged && newData.date_from && newData.date_to) {
      newData.num_days = countLeaveDays(newData.date_from, newData.date_to, leave_type);
    }
    setLeaveData(newData);
  };

  // Wellness Leave first-application policy check
  // First application = balance is still at full default (5 days)
  const isFirstWellness = leaveData.leave_type === 'Wellness Leave' && Number(employee.wellness_leave) === 5;
  const wellnessWarning = isFirstWellness && (numDays > 3 || numDays < 1);
  const isInvalidRange = leaveData.date_from && leaveData.date_to && new Date(leaveData.date_to) < new Date(leaveData.date_from);
  // A range made only of Sundays gives 0 leave days
  const isSundayOnly = !isInvalidRange && Number(numDays) <= 0 && holidaysLeftOut.length === 0;
  const blockSubmit = filingLocked || wellnessWarning || isInvalidRange || isSundayOnly || saving || (!!checked?.problem && !confirmed);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (blockSubmit || sending.current) return; // Guard
    sending.current = true;
    setSaving(true);
    // Submitted before the day check has answered: finish it first
    let answer = checked;
    if (hasDates && !answer) { // also when an earlier check could not be answered
      answer = await askDayCheck();
      setDayCheck(answer);
    }
    const num_days = daysToSave(answer);
    const confirmClosed = isConfirmed(answer) ? { confirm_closed: true } : {};
    if ((answer?.problem && !isConfirmed(answer)) || Number(num_days) <= 0 || (isFirstWellness && num_days > 3)) { // the form now shows why
      sending.current = false;
      setSaving(false);
      return;
    }
    if (edit) {
      const { employee_id, ...details } = { ...leaveData, num_days, ...confirmClosed };
      try {
        await edit.onSave({ ...details, correction_note: correctionNote });
        showToast('Leave application updated', 'success');
        onSuccess();
        onClose();
      } catch (err) {
        showToast(err.response?.data?.error || err.message || 'Failed to update the leave application', 'error');
        onSuccess(); // refresh: a failed edit may have put the original back
        setRound(n => n + 1); // the holidays or the other leaves may have changed
      } finally {
        sending.current = false;
        setSaving(false);
      }
      return;
    }
    try {
      await api.post('/leaves/apply', { ...leaveData, num_days, ...confirmClosed });
      showToast('Leave application submitted for approval', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to submit leave application', 'error');
      setRound(n => n + 1); // the holidays or the other leaves may have changed
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const handleCancelLeave = async () => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    try {
      await edit.onCancel();
      showToast('Leave removed. No leave days are used.', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      showToast(err.message || 'The leave could not be removed.', 'error');
      onSuccess(); // refresh the list
      setRound(n => n + 1);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content fade-in" style={{ maxWidth: '600px' }}>
        <div className="flex-between mb-32">
          <div>
            <h2 className="font-bold mb-4" style={{ fontSize: '1.5rem' }}>{edit ? 'Edit Leave Application' : 'Encode Leave Application'}</h2>
            <p className="text-small text-muted font-bold">For: {employee.full_name}</p>
          </div>
          <button onClick={onClose} className="icon-btn"><X size={24} /></button>
        </div>

        {edit?.note && (
          <p className="text-small font-bold" style={{ background: 'var(--accent-light)', border: '1px solid var(--brand-pale)', color: 'var(--accent)', borderRadius: '8px', padding: '10px 14px', marginTop: '-16px', marginBottom: '20px', lineHeight: 1.5 }}>
            {edit.note}
          </p>
        )}

        {filingLocked && (
          <div
            role="alert"
            style={{
              background: '#fef2f2', border: '1px solid #fecaca', borderLeft: '4px solid #dc2626',
              color: '#991b1b', borderRadius: '8px', padding: '12px 16px', marginTop: '-16px', marginBottom: '24px',
              fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.5
            }}
          >
            ⚠ {filingStatus.message}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="label">Type of Leave</label>
            <select 
              className="input-field" 
              value={leaveData.leave_type} 
              onChange={e => handleLeaveTypeChange(e.target.value)}
            >
              <optgroup label="Earned Credits">
                {earnedLeaves.map(l => <option key={l} value={l}>{l}</option>)}
              </optgroup>
              <optgroup label="Privilege Leaves">
                {privilegeLeaves.map(l => <option key={l} value={l}>{l}</option>)}
              </optgroup>
            </select>
            {leaveData.leave_type === 'Force Leave' && (
              Number(employee.force_leave) <= 0 ? (
                <p role="alert" style={{ color: '#b45309', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                  ⚠ Force Leave is used up (0 / 5). File this leave as Vacation Leave or Sick Leave instead.{' '}
                  <button type="button" onClick={() => handleLeaveTypeChange('Vacation Leave')}
                    style={{ background: 'none', border: 'none', padding: 0, color: 'var(--primary)', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>
                    Switch to Vacation Leave
                  </button>
                </p>
              ) : (
                <p style={{ color: 'var(--text-muted, #64748b)', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                  Force Leave is also deducted from VL. Force Leave left: {Number(employee.force_leave)} / 5 · VL balance: {Number(employee.vacation_leave || 0).toFixed(3)}
                </p>
              )
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
            <div className="form-group">
              <label className="label">Date From</label>
              <input 
                type="date" 
                className="input-field" 
                style={{ borderColor: isInvalidRange ? '#dc2626' : '' }}
                value={leaveData.date_from} 
                onChange={e => handleDateChange('date_from', e.target.value)} 
              />
            </div>
            <div className="form-group">
              <label className="label">Date To</label>
              <input 
                type="date" 
                className="input-field" 
                style={{ borderColor: isInvalidRange ? '#dc2626' : '' }}
                value={leaveData.date_to} 
                onChange={e => handleDateChange('date_to', e.target.value)} 
              />
            </div>
          </div>

          {isInvalidRange && (
            <p style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '-12px', marginBottom: '16px', fontWeight: 600 }}>
              ⚠ Invalid Range: "Date To" cannot be earlier than "Date From".
            </p>
          )}

          <div className="form-group">
            <label className="label">Inclusive Dates</label>
            <input 
              type="text" 
              className="input-field" 
              required 
              placeholder="SEPT 8, 27, 28-29"
              value={leaveData.inclusive_dates} 
              onChange={e => handleDateChange('inclusive_dates', e.target.value)} 
            />
            {checked?.problem && !isInvalidRange && (
              <p role="alert" style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                ⚠ {checked.problem}
              </p>
            )}
            {mayConfirm && !isInvalidRange && (
              <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginTop: '8px', fontSize: '0.75rem', fontWeight: 600, lineHeight: 1.4, cursor: 'pointer' }}>
                <input type="checkbox" checked={confirmed} onChange={e => setConfirmedKey(e.target.checked ? datesKey : null)} />
                Yes, I already returned those days. Continue.
              </label>
            )}
            {checked?.unreadable?.length > 0 && (
              <p style={{ color: '#b45309', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                Please check this employee's other leave yourself. Its dates are not clear: {checked.unreadable.map(l => `${l.leave_type} "${l.inclusive_dates || 'no dates'}"`).join(', ')}
              </p>
            )}
            {canCancel && (
              <button type="button" className="btn-secondary" style={{ marginTop: '10px' }} disabled={saving} onClick={handleCancelLeave}>
                Remove This Leave (holiday only)
              </button>
            )}
          </div>

          <div className="form-group">
            <label className="label">Number of Days</label>
            <input 
              type="text" 
              className="input-field" 
              readOnly
              value={numDays} 
              style={{ 
                borderColor: wellnessWarning ? '#dc2626' : '',
                backgroundColor: '#f8fafc',
                cursor: 'not-allowed',
                fontWeight: 'bold',
                color: 'var(--primary)'
              }}
            />
            {holidaysLeftOut.length > 0 && !isInvalidRange && (
              <p style={{ color: 'var(--accent)', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                Holiday, not counted as leave: {holidaysLeftOut.map(h => `${holidayDay(h.date)} (${h.name})`).join(', ')}
              </p>
            )}
            {edit && checked && !checked.problem && Number(numDays) !== Number(edit.initial.num_days) && (
              <p style={{ color: '#b45309', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                This leave was {countOf(edit.initial.num_days)}. It will become {countOf(numDays)} when you save.
              </p>
            )}
            {wellnessWarning && (
              <p style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                ⚠ Wellness Leave Policy: The first application is limited to a maximum of 3 days (minimum of 1 day).
              </p>
            )}
            {isSundayOnly && !wellnessWarning && (
              <p style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                ⚠ The selected dates fall on Sunday only. Sundays are not counted as leave days.
              </p>
            )}
          </div>

          <div className="form-group">
            <label className="label">Reason / Details</label>
            <textarea 
              className="input-field" 
              style={{ minHeight: '100px', resize: 'vertical' }}
              value={leaveData.reason} 
              onChange={e => setLeaveData({...leaveData, reason: e.target.value})}
              placeholder="e.g. Illness, Vacation, etc."
            />
          </div>

          {edit && (
            <div className="form-group">
              <label className="label">Reason for Correction <span style={{ opacity: 0.5, fontWeight: 400 }}>(Optional)</span></label>
              <input
                type="text"
                className="input-field"
                maxLength={500}
                value={correctionNote}
                onChange={e => setCorrectionNote(e.target.value)}
                placeholder="e.g. Employee reported back to work a day early"
              />
              <p className="text-small text-muted" style={{ marginTop: '4px' }}>Kept in the correction history with the old and new values.</p>
            </div>
          )}

          <div className="flex-between" style={{ marginTop: '40px', gap: '16px' }}>
            <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button 
              type="submit" 
              className="btn-primary" 
              style={{ flex: 1.5, opacity: blockSubmit ? 0.5 : 1, cursor: blockSubmit ? 'not-allowed' : 'pointer' }}
              disabled={blockSubmit}
            >
              <Calendar size={18} />
              {edit ? (saving ? 'Saving...' : 'Save Changes') : 'Submit Application'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EncodeLeaveModal;
