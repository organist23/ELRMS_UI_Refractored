import React, { useEffect, useState } from 'react';
import { X, History } from 'lucide-react';
import { fetchCorrectionHistory } from '../../utils/corrections';

// Correction history of one record (read-only): every saved edit with the old and new values,
// who saved it, when, and the optional reason. Rows come from correction_log, which is only added to.
const LABELS = {
  status: 'Status', // changes only when a leave without leave days is cancelled
  leave_type: 'Leave type',
  date_from: 'Date from',
  date_to: 'Date to',
  num_days: 'Days',
  inclusive_dates: 'Inclusive dates',
  reason: 'Reason',
  equivalent_day: 'Equivalent day',
  period_text: 'Period',
  remarks: 'Remarks',
  vl_days: 'VL days',
  sl_days: 'SL days',
};

const show = (v) => (v === null || v === undefined || v === '' ? '(blank)' : String(v));

const CorrectionHistoryModal = ({ type, record, title, onClose }) => {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchCorrectionHistory(type, record.id, record.employee_id)
      .then(setRows)
      .catch(err => setError(err.response?.data?.error || 'Could not load the history'));
  }, [type, record.id, record.employee_id]);

  return (
    <div className="modal-overlay">
      <div className="modal-content fade-in correction-history" style={{ maxWidth: '640px' }}>
        <div className="flex-between mb-24">
          <div>
            <h2 className="font-bold mb-4" style={{ fontSize: '1.375rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <History size={20} style={{ color: 'var(--accent)' }} />
              Correction History
            </h2>
            <p className="text-small text-muted font-bold">{title} · {record.full_name}</p>
          </div>
          <button onClick={onClose} className="icon-btn" aria-label="Close"><X size={24} /></button>
        </div>

        {error && <p role="alert" style={{ color: '#dc2626', fontWeight: 600 }}>{error}</p>}
        {!error && rows === null && <p className="text-muted">Loading...</p>}
        {rows && rows.length === 0 && <p className="text-muted">No corrections recorded for this record.</p>}

        {rows && rows.length > 0 && (
          <ol className="ch-list">
            {rows.map((r, i) => {
              const keys = Object.keys(LABELS).filter(k => k in r.after_data || k in r.before_data);
              const changed = keys.filter(k => show(r.before_data[k]) !== show(r.after_data[k]));
              return (
                <li key={r.id} className="ch-item">
                  <div className="ch-head">
                    <span className="font-bold">#{i + 1} · {new Date(r.changed_at).toLocaleString()}</span>
                    <span className="text-muted">
                      by {r.changed_by || 'unknown'}
                      {r.before_data.status ? ` · edited while ${r.before_data.status}` : ''}
                    </span>
                  </div>
                  {changed.length > 0 ? (
                    <table className="ch-table">
                      <tbody>
                        {changed.map(k => (
                          <tr key={k}>
                            <th>{LABELS[k]}</th>
                            <td className="ch-old">{show(r.before_data[k])}</td>
                            <td className="ch-arrow">→</td>
                            <td className="ch-new">{show(r.after_data[k])}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-small text-muted">Saved with no change to the details.</p>
                  )}
                  {r.note && <p className="ch-note">Reason: {r.note}</p>}
                </li>
              );
            })}
          </ol>
        )}

        <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export default CorrectionHistoryModal;
