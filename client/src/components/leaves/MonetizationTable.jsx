import React from 'react';
import { Banknote } from 'lucide-react';
import Pagination from '../Pagination';
import MonthClosedNote from './MonthClosedNote';
import EmployeeLink from './EmployeeLink';
import EditButton from './EditButton';
import HistoryButton from './HistoryButton';

// Approval Queue: "Monetizations" card (client-paged, Edit only).
// A monetization from a closed month, or one already corrected (its newer record is listed), cannot be edited.
const MonetizationTable = ({ filtered, paginated, totalPages, page, setPage, loading, processing, onEdit, historyCount = () => 0, onHistory }) => (
  <div className="premium-card mb-40">
    <h3 className="flex items-center gap-10 mb-24 font-bold" style={{ fontSize: '1.25rem' }}>
      <Banknote size={22} color="var(--accent)" />
      <span>Monetizations</span>
    </h3>
    {filtered.length > 0 ? (
      <>
        <div
          className="data-table-container leaves-scroll-container"
          style={{ opacity: loading ? 0.7 : 1, transition: 'opacity 0.15s ease-in-out', pointerEvents: loading ? 'none' : 'auto' }}
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Recorded On</th>
                <th>Employee</th>
                <th>Details</th>
                <th>Days</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {paginated.map(m => (
                <tr key={`mon-${m.id}`} style={m.is_corrected ? { opacity: 0.6 } : undefined}>
                  <td className="text-small" style={{ color: 'var(--secondary)' }}>{new Date(m.action_date).toLocaleDateString()}</td>
                  <td className="font-bold"><EmployeeLink leave={m} /></td>
                  <td className="text-small">
                    <div className="font-bold" style={{ color: 'var(--primary)' }}>Monetization • {m.period_text}</div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '12px' }}>
                      <span className="font-bold" style={{ color: 'var(--primary)', fontSize: '0.75rem' }}>VL: {m.vl}</span>
                      <span className="font-bold" style={{ color: 'var(--primary)', fontSize: '0.75rem' }}>SL: {m.sl}</span>
                    </div>
                  </td>
                  <td>
                    {m.is_corrected ? (
                      <span className="text-small font-bold" style={{ color: '#94a3b8', fontSize: '0.7rem' }} title="This monetization was edited; the corrected record is listed separately">Corrected</span>
                    ) : m.is_closed ? <MonthClosedNote /> : (
                      <EditButton onClick={() => onEdit(m)} disabled={processing} title="Edit monetization" />
                    )}
                    <HistoryButton count={historyCount('MONETIZATION', m.id, m.employee_id)} onClick={() => onHistory('MONETIZATION', m)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {totalPages > 1 ? (
          <Pagination page={page} totalPages={totalPages} loading={loading} setPage={setPage}>
            Showing {paginated.length} of {filtered.length} monetizations
          </Pagination>
        ) : (
          <p className="queue-count text-small text-muted font-bold">Showing {paginated.length} of {filtered.length} {filtered.length === 1 ? 'monetization' : 'monetizations'}</p>
        )}
      </>
    ) : (
      <div style={{ textAlign: 'center', padding: '60px 0' }}>
        <p className="text-muted">No monetizations found.</p>
      </div>
    )}
  </div>
);

export default MonetizationTable;
