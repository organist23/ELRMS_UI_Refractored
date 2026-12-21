// Cancel a saved leave that has no leave days (all holidays or Sundays). See server/routes/leaveCancel.js.
// The days are given back by the existing Undo Approval; the cancel step only changes the status.
import api from './api';

const errorText = (err, fallback) => err?.response?.data?.error || err?.message || fallback;

export const cancelLeave = async (leave) => {
  const wasApproved = leave.status === 'Approved';
  if (wasApproved) {
    // read-only check first: if it would be refused, nothing is undone
    try {
      await api.post(`/leaves/${leave.id}/cancel/check`);
    } catch (err) {
      throw new Error(`${errorText(err, 'The leave cannot be removed.')} Nothing was changed.`);
    }
    await api.post('/leaves/undo', { application_id: leave.id }); // nothing changed yet if this fails
  }
  try {
    await api.post(`/leaves/${leave.id}/cancel`, { edit_context: leave.status });
  } catch (err) {
    const reason = errorText(err, 'The leave could not be removed.');
    if (!wasApproved) throw new Error(reason);
    try {
      await api.post('/leaves/approve', { application_id: leave.id }); // back to how it was
    } catch (restoreErr) {
      throw new Error(`${reason} The leave is now in Pending Requests. Please check it and approve it again. ${errorText(restoreErr, '')}`);
    }
    throw new Error(`${reason} Nothing was changed.`);
  }
};
