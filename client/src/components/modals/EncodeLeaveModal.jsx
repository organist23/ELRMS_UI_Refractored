import React, { useState, useEffect, useRef } from 'react';
import api from '../../utils/api';
import { X, Calendar } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import { countLeaveDays, CALENDAR_DAY_LEAVES } from '../../utils/leaveDays';

const holidayDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

// Edit mode (Approval Queue "Edit"): pass edit = { id, initial, onSave }. The form opens filled with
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
  const datesKey = JSON.stringify([leave_type, inclusive_dates, date_from, date_to]);
  const hasDates = !!(inclusive_dates.trim() || (date_from && date_to));
  const [dayCheck, setDayCheck] = useState(null); // { key, correct_days, holidays, problem }
  const askDayCheck = async () => {
    try {
      const res = await api.post('/leaves/day-check', { employee_id: employee.id, application_id: edit?.id, leave_type, inclusive_dates, date_from, date_to });
      return { ...res.data, key: datesKey };
    } catch {
      return { key: datesKey, correct_days: null, holidays: [], problem: null }; // unknown: the server still checks on save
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
  }, [datesKey]);
  const checked = hasDates && dayCheck?.key === datesKey ? dayCheck : null; // never the answer for earlier dates
  const holidaysLeftOut = checked?.holidays || [];
  // Days to save: without holidays; an edit is always counted again. Otherwise the form's own count, as before.
  const daysToSave = (answer) => (answer && answer.correct_days !== null && (edit || answer.holidays.length > 0)
    ? answer.correct_days : leaveData.num_days);
  const numDays = daysToSave(checked);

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
    
    // 1. If date range changes, suggest inclusive dates
    if ((field === 'date_from' || field === 'date_to') && newData.date_from && newData.date_to) {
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
  const isSundayOnly = !isInvalidRange && Number(numDays) < 1 && holidaysLeftOut.length === 0;
  const blockSubmit = filingLocked || wellnessWarning || isInvalidRange || isSundayOnly || saving || !!checked?.problem;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (blockSubmit || sending.current) return; // Guard
    sending.current = true;
    setSaving(true);
    // Submitted before the day check has answered: finish it first
    let answer = checked;
    if (hasDates && !answer) {
      answer = await askDayCheck();
      setDayCheck(answer);
    }
    const num_days = daysToSave(answer);
    if (answer?.problem || Number(num_days) < 1 || (isFirstWellness && num_days > 3)) { // the form now shows why
      sending.current = false;
      setSaving(false);
      return;
    }
    if (edit) {
      const { employee_id, ...details } = { ...leaveData, num_days };
      try {
        await edit.onSave({ ...details, correction_note: correctionNote });
        showToast('Leave application updated', 'success');
        onSuccess();
        onClose();
      } catch (err) {
        showToast(err.response?.data?.error || err.message || 'Failed to update the leave application', 'error');
        onSuccess(); // refresh: a failed edit may have put the original back
      } finally {
        sending.current = false;
        setSaving(false);
      }
      return;
    }
    try {
      await api.post('/leaves/apply', { ...leaveData, num_days });
      showToast('Leave application submitted for approval', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to submit leave application', 'error');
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
                Not counted (holiday): {holidaysLeftOut.map(h => `${holidayDay(h.date)} (${h.name})`).join(', ')}
              </p>
            )}
            {edit && checked && !checked.problem && Number(numDays) !== Number(edit.initial.num_days) && (
              <p style={{ color: '#b45309', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600, lineHeight: 1.4 }}>
                This leave is saved as {Number(edit.initial.num_days)} day(s). Saving changes it to {Number(numDays)} day(s).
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
