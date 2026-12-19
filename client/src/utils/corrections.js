// Corrections (edit a leave, tardy deduction or monetization).
// Balances are only changed by the existing core actions, run here one after another:
//   Approved leave : Undo Approval -> save new details -> Approve
//   Pending leave  : save new details (no balance change)
//   Tardy          : Undo Deduction -> save new details -> Redo Deduction
//   Monetization   : reverse the old one -> Monetize with the new values
// If a later step fails, the original values are put back with the same core actions, so the record
// ends as it was. Every step is still checked by the server (closed month, rollover, balances).
// Every saved change is also kept in the correction history (correction_log, see server/routes/corrections.js):
// details may include correction_note (optional reason); edit_context says what the record was when Edit was clicked.
import api from './api';
import { toDateInputValue } from './dateInput';

const errorText = (err, fallback) => err?.response?.data?.error || err?.message || fallback;

// Live employee record (with balances), the same one the Employees page uses. Inactive ones included.
export const fetchEmployee = async (id) => {
  const { data } = await api.get('/employees', { params: { page: 1, limit: 100000, search: id, include_inactive: true } });
  return (data.data || []).find(e => String(e.id) === String(id)) || null;
};

const leaveDetails = (leave) => ({
  leave_type: leave.leave_type,
  // the API sends DATE columns as ISO timestamps; send them back as YYYY-MM-DD (local day)
  date_from: toDateInputValue(leave.date_from) || null,
  date_to: toDateInputValue(leave.date_to) || null,
  num_days: leave.num_days,
  inclusive_dates: leave.inclusive_dates,
  reason: leave.reason,
});

export const editPendingLeave = (leave, details) => api.put(`/leaves/${leave.id}/details`, { ...details, edit_context: 'Pending Approval' });

export const editApprovedLeave = async (leave, details) => {
  await api.post('/leaves/undo', { application_id: leave.id }); // nothing changed yet if this fails
  let saved = false;
  try {
    await api.put(`/leaves/${leave.id}/details`, { ...details, edit_context: 'Approved' });
    saved = true;
    await api.post('/leaves/approve', { application_id: leave.id });
  } catch (err) {
    const reason = errorText(err, 'Saving the changes failed');
    try {
      // the original details are written back only if the new ones were saved (Approve failed after)
      if (saved) await api.put(`/leaves/${leave.id}/details`, { ...leaveDetails(leave), edit_context: 'Approved', correction_note: `Original values put back: ${reason}` });
      await api.post('/leaves/approve', { application_id: leave.id });
    } catch (restoreErr) {
      throw new Error(`${reason}. The leave could not be re-approved with its original values and is now in Pending Requests: ${errorText(restoreErr, 'please approve it again')}`);
    }
    throw new Error(`${reason}. Nothing was changed: the original leave was approved again.`);
  }
};

export const editTardy = async (tardy, details) => {
  await api.post('/tardy/undo', { tardy_id: tardy.id });
  let saved = false;
  try {
    await api.put(`/tardy/${tardy.id}/details`, { ...details, edit_context: 'Deducted' });
    saved = true;
    await api.post('/tardy/redo', { tardy_id: tardy.id });
  } catch (err) {
    const reason = errorText(err, 'Saving the changes failed');
    try {
      if (saved) await api.put(`/tardy/${tardy.id}/details`, { equivalent_day: tardy.equivalent_day, period_text: tardy.period_text, remarks: tardy.remarks, edit_context: 'Deducted', correction_note: `Original values put back: ${reason}` });
      await api.post('/tardy/redo', { tardy_id: tardy.id });
    } catch (restoreErr) {
      throw new Error(`${reason}. The deduction could not be re-applied and is now Undone: ${errorText(restoreErr, 'use Redo Deduction')}`);
    }
    throw new Error(`${reason}. Nothing was changed: the original deduction was applied again.`);
  }
};

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

// "DECEMBER 2026" -> { month: 12, year: 2026 }
// Correction history of one record (oldest first) and the list of records that have one
export const fetchCorrectionHistory = (type, id) => api.get(`/corrections/${type}/${id}`).then(r => r.data);
export const fetchCorrectionSummary = () => api.get('/corrections/summary').then(r => r.data);

export const parseMonetizationPeriod = (periodText) => {
  const [m, y] = String(periodText || '').trim().split(/\s+/);
  const month = MONTHS.indexOf((m || '').toUpperCase()) + 1;
  const year = parseInt(y, 10);
  return { month: month || null, year: Number.isInteger(year) ? year : null };
};

export const editMonetization = async (m, values) => {
  // The server checks first that the new values fit, so a refused edit changes nothing
  const { correction_note, ...monetize } = values;
  await api.post(`/monetization/${m.id}/reverse`, { vl_days: monetize.vl_days, sl_days: monetize.sl_days, month: monetize.month, year: monetize.year, correction_note });
  try {
    return await api.post('/monetization', { employee_id: m.employee_id, ...monetize });
  } catch (err) {
    const reason = errorText(err, 'Saving the changes failed');
    const old = parseMonetizationPeriod(m.period_text);
    try {
      await api.post('/monetization', { employee_id: m.employee_id, vl_days: m.vl, sl_days: m.sl, month: old.month, year: old.year });
      await api.post(`/corrections/monetization/${m.id}/not-applied`, { reason }).catch(() => {}); // history only
    } catch (restoreErr) {
      throw new Error(`${reason}. The original monetization (VL ${m.vl} / SL ${m.sl}) could not be recorded again: ${errorText(restoreErr, 'please monetize it again')}`);
    }
    throw new Error(`${reason}. Nothing was changed: the original monetization was recorded again.`);
  }
};
