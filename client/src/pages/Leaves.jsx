import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../utils/api';
import { Search } from 'lucide-react';
import PendingTable from '../components/leaves/PendingTable';
import HistoryTable from '../components/leaves/HistoryTable';
import TardyTable from '../components/leaves/TardyTable';
import MonetizationTable from '../components/leaves/MonetizationTable';
import EncodeLeaveModal from '../components/modals/EncodeLeaveModal';
import EquivalentDayModal from '../components/modals/EquivalentDayModal';
import MonetizeModal from '../components/modals/MonetizeModal';
import CorrectionHistoryModal from '../components/leaves/CorrectionHistoryModal';
import { toDateInputValue } from '../utils/dateInput';
import { fetchEmployee, fetchCorrectionSummary, editPendingLeave, editApprovedLeave, editTardy, editMonetization, parseMonetizationPeriod } from '../utils/corrections';
import { cancelLeave } from '../utils/cancelLeave';
import { useNotification } from '../context/NotificationContext';
import './approvalQueue.css';

// leave type -> leave_balances field (same mapping as the server's helpers/leaveTypes.js)
const LEAVE_FIELD = {
  'Vacation Leave': 'vacation_leave',
  'Sick Leave': 'sick_leave',
  'Special Leave': 'special_leave',
  'Force Leave': 'force_leave',
  'Wellness Leave': 'wellness_leave',
  'Solo Parent Leave': 'solo_parent_leave',
  'Maternity Leave': 'maternity_leave',
  'Paternity Leave': 'paternity_leave',
  'Special Benefits for Women': 'special_benefits_for_women'
};

// Note at the top of Edit for an approved leave (text only). Saving runs Undo, which gives back only the days with
// pay, and then Approve, which splits the days into paid and unpaid again from the balance at that moment. Only
// Vacation and Sick Leave may be partly without pay: for the other types the server refuses the save when the
// credits do not cover all the days.
const approvedNote = ({ leave_type, with_pay, without_pay }) => {
  const paid = Number(with_pay);
  const unpaid = Number(without_pay);
  const mayBeUnpaid = ['Vacation Leave', 'Sick Leave'].includes(leave_type);
  const needsCredits = `If it stays ${leave_type}, changes can be saved only when the employee has enough credits for all the days, and`;
  let effect = 'Example: if you change 3 days to 2 days, 1 day goes back to the employee.';
  if (unpaid > 0) {
    const has = `This leave has ${unpaid} day${unpaid === 1 ? '' : 's'} without pay`;
    effect = mayBeUnpaid
      ? `${has}, so making it shorter may not add days back to the balance. Saving any change, even only the reason, works out the pay again from the current balance: if the employee has credits now, days without pay may become paid and be deducted.`
      : `${has}. ${needsCredits} all of them are then paid and deducted.`;
  } else if (!(paid > 0)) {
    effect = `This leave has no paid or unpaid days on record, so no days are given back. ${mayBeUnpaid ? 'Saving any change may deduct its days from the balance.' : `${needsCredits} they are then deducted.`}`;
  }
  return [
    'This leave is already approved. Change only what is wrong, then click Save Changes. The balance is corrected for you.',
    effect,
    paid > 0 ? 'Any balance shown here already has the days of this leave added back.' : '',
  ].filter(Boolean).join(' ');
};

const Leaves = () => {
  const location = useLocation(); // Used to detect page navigation and re-sync is_closed state
  const { showToast, confirm } = useNotification();
  const [pendingLeaves, setPendingLeaves] = useState([]);
  const [historyLeaves, setHistoryLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [processing, setProcessing] = useState(false);
  
  // History Pagination
  const [historyPage, setHistoryPage] = useState(1);
  const [totalHistoryPages, setTotalHistoryPages] = useState(1);
  const [totalHistoryRecords, setTotalHistoryRecords] = useState(0);
  const [tardyRecords, setTardyRecords] = useState([]);

  // Tardy Pagination
  const [tardyPage, setTardyPage] = useState(1);
  const tardyLimit = 10;

  // Monetizations (client-paged like Tardy)
  const [monetizations, setMonetizations] = useState([]);
  const [monetizePage, setMonetizePage] = useState(1);

  // Edit (corrections): { kind: 'leave' | 'tardy' | 'monetize', record, employee }
  const [editing, setEditing] = useState(null);

  // Correction history: which records have one ("History (n)" links), and the one being viewed
  const [historyCounts, setHistoryCounts] = useState({});
  const [viewingHistory, setViewingHistory] = useState(null); // { type, record }
  // keyed by employee too: after importing an older backup, a record id can belong to another employee
  const historyCount = (type, id, employeeId) => historyCounts[`${type}:${id}:${employeeId}`] || 0;

  const fetchPendingAndTardy = async () => {
    setLoading(true);
    try {
      // Fetch Pending
      const pendingRes = await api.get('/leaves/pending').catch(err => {
        console.error('Pending fetch failed', err);
        return { data: [] };
      });
      setPendingLeaves(pendingRes.data);

      // Fetch Tardy
      const tardyRes = await api.get('/tardy').catch(err => {
        console.error('Tardy fetch failed', err);
        return { data: [] };
      });
      setTardyRecords(tardyRes.data);

      // Fetch Monetizations
      const monetizeRes = await api.get('/monetization').catch(err => {
        console.error('Monetization fetch failed', err);
        return { data: [] };
      });
      setMonetizations(monetizeRes.data);

      // Correction history summary (only for the History links; the lists work without it)
      const summary = await fetchCorrectionSummary().catch(() => []);
      setHistoryCounts(Object.fromEntries(summary.map(r => [`${r.record_type}:${r.record_id}:${r.employee_id}`, Number(r.edits)])));
    } catch (err) {
      console.error('Critical fetch error', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchHistory = async () => {
    try {
      const historyRes = await api.get(`/leaves/history?page=${historyPage}&search=${debouncedSearch}`).catch(err => {
        console.error('History fetch failed', err);
        return { data: { data: [], totalPages: 1, total: 0 } };
      });
      setHistoryLeaves(historyRes.data.data || []);
      setTotalHistoryPages(historyRes.data.totalPages || 1);
      setTotalHistoryRecords(historyRes.data.total || 0);
    } catch (err) {
      console.error('History fetch error', err);
    }
  };

  useEffect(() => {
    fetchPendingAndTardy();
  }, [location.pathname]);

  useEffect(() => {
    fetchHistory();
  }, [historyPage, debouncedSearch, location.pathname]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setHistoryPage(1); // reset to page 1 on new search
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  useEffect(() => {
    setTardyPage(1);
    setMonetizePage(1);
  }, [search]);

  // Open the record's form filled in. The balances shown are the ones the employee will have once
  // the old record is taken back (approved leave / tardy / monetization), so the form's checks match
  // what the server checks after its Undo step.
  const openEdit = async (kind, record) => {
    if (processing) return;
    try {
      setProcessing(true);
      const emp = await fetchEmployee(record.employee_id);
      if (!emp) throw new Error('Employee record not found.');
      const employee = { ...emp };
      const add = (field, days) => { employee[field] = Number(employee[field] || 0) + Number(days || 0); };
      if (kind === 'leave' && record.status === 'Approved') {
        const field = LEAVE_FIELD[record.leave_type];
        if (field) add(field, record.with_pay);
        if (record.leave_type === 'Force Leave') add('vacation_leave', record.with_pay);
      }
      if (kind === 'tardy') add('vacation_leave', record.deducted_with_pay ?? record.equivalent_day);
      if (kind === 'monetize') { add('vacation_leave', record.vl); add('sick_leave', record.sl); }
      setEditing({ kind, record, employee });
    } catch (err) {
      showToast(err.response?.data?.error || err.message || 'Could not open the record', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const refreshAll = () => { fetchPendingAndTardy(); fetchHistory(); };

  const handleAction = async (id, action, leave = null) => {
    if (processing) return; // Prevent overlapping actions

    let confirmTitle = 'Confirm Action';
    let confirmMsg = `Are you sure you want to ${action} this leave application? This will update employee balances and creates a ledger record.`;

    // Special confirmation for Force Leave rejection
    if (action === 'reject' && leave?.leave_type === 'Force Leave') {
      confirmTitle = 'Exigency of Service';
      confirmMsg = `Exigency of service: the ${Number(leave.num_days)} day(s) of Force Leave will be transferred to the VL. Proceed?`;
    }

    // Force Leave approval: the days are also deducted from VL (CSC rule)
    if (action === 'approve' && leave?.leave_type === 'Force Leave') {
      confirmMsg = `Approve ${Number(leave.num_days)} day(s) of Force Leave? The days are deducted from both Force Leave and VL, and recorded on the leave card. Proceed?`;
    }

    const isConfirmed = await confirm(confirmTitle, confirmMsg);
    if (!isConfirmed) return;

    try {
      setProcessing(true);
      if (action === 'approve') {
        // manual: the days are checked first (holidays, duplicates), see server/routes/leaveGuard.js
        const send = (more = {}) => api.post('/leaves/approve', { application_id: id, manual: true, ...more });
        try {
          await send();
        } catch (err) {
          if (!err.response?.data?.can_confirm) throw err;
          if (!(await confirm('Same Date as an Older Leave', `${err.response.data.error} Approve anyway?`))) return;
          await send({ confirm_closed: true });
        }
      } else {
        await api.post(`/leaves/${action}`, { application_id: id });
      }
      showToast(`${action.charAt(0).toUpperCase() + action.slice(1)} completed successfully.`, 'success');
      fetchPendingAndTardy();
      fetchHistory();
    } catch (err) {
      showToast(err.response?.data?.error || `Failed to ${action}`, 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleTardyAction = async (tardyId, action) => {
    if (processing) return;
    const label = action === 'undo' ? 'Undo Deduction' : 'Redo Deduction';
    const msg = action === 'undo'
      ? 'This will restore the deducted VL back to the employee. Proceed?'
      : 'This will re-apply the VL deduction. Proceed?';
    const confirmed = await confirm(label, msg);
    if (!confirmed) return;

    try {
      setProcessing(true);
      await api.post(`/tardy/${action}`, { tardy_id: tardyId });
      showToast(`${label} completed successfully.`, 'success');
      fetchPendingAndTardy();
      fetchHistory();
    } catch (err) {
      showToast(err.response?.data?.error || `Failed to ${action} tardy`, 'error');
    } finally {
      setProcessing(false);
    }
  };

  const filteredPending = pendingLeaves.filter(l =>
    (l.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
    (l.employee_id || '').toLowerCase().includes(search.toLowerCase())
  );

  const filteredHistory = historyLeaves; // server-side filtered now

  const filteredTardy = tardyRecords.filter(t =>
    (t.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
    (t.employee_id || '').toLowerCase().includes(search.toLowerCase())
  );

  const filteredMonetizations = monetizations.filter(m =>
    (m.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
    (m.employee_id || '').toLowerCase().includes(search.toLowerCase())
  );
  const totalMonetizePages = Math.ceil(filteredMonetizations.length / tardyLimit);
  const paginatedMonetizations = filteredMonetizations.slice((monetizePage - 1) * tardyLimit, monetizePage * tardyLimit);

  const totalTardyPages = Math.ceil(filteredTardy.length / tardyLimit);
  const paginatedTardy = filteredTardy.slice(
    (tardyPage - 1) * tardyLimit,
    tardyPage * tardyLimit
  );

  const isInitialLoad = loading && pendingLeaves.length === 0 && historyLeaves.length === 0 && tardyRecords.length === 0;
  if (isInitialLoad) return <div style={{ padding: '48px', textAlign: 'center', color: 'var(--secondary)' }}>Loading Queue...</div>;

  return (
    <div className="fade-in approval-queue">
      <header className="flex-between mb-40">
        <div>
          <h1 className="font-bold mb-8" style={{ fontSize: '2.25rem' }}>Approval Queue</h1>
          <p className="text-muted">Review and process pending leave applications. Logic is applied upon approval.</p>
        </div>

        <div style={{ position: 'relative', width: '350px' }}>
          <Search size={18} className="search-icon" style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }} />
          <input
            type="text"
            className="input-field"
            style={{ paddingLeft: '44px' }}
            placeholder="Search by Employee or ID..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </header>

      <PendingTable
        filteredPending={filteredPending}
        loading={loading}
        processing={processing}
        handleAction={handleAction}
        onEdit={(leave) => openEdit('leave', leave)}
        historyCount={historyCount}
        onHistory={(type, record) => setViewingHistory({ type, record })}
      />

      <HistoryTable
        filteredHistory={filteredHistory}
        loading={loading}
        processing={processing}
        handleAction={handleAction}
        onEdit={(leave) => openEdit('leave', leave)}
        historyCount={historyCount}
        onHistory={(type, record) => setViewingHistory({ type, record })}
        historyPage={historyPage}
        setHistoryPage={setHistoryPage}
        totalHistoryPages={totalHistoryPages}
        totalHistoryRecords={totalHistoryRecords}
      />

      <TardyTable
        filteredTardy={filteredTardy}
        paginatedTardy={paginatedTardy}
        totalTardyPages={totalTardyPages}
        tardyPage={tardyPage}
        setTardyPage={setTardyPage}
        search={search}
        loading={loading}
        processing={processing}
        handleTardyAction={handleTardyAction}
        onEdit={(tardy) => openEdit('tardy', tardy)}
        historyCount={historyCount}
        onHistory={(type, record) => setViewingHistory({ type, record })}
      />

      <MonetizationTable
        filtered={filteredMonetizations}
        paginated={paginatedMonetizations}
        totalPages={totalMonetizePages}
        page={monetizePage}
        setPage={setMonetizePage}
        loading={loading}
        processing={processing}
        onEdit={(m) => openEdit('monetize', m)}
        historyCount={historyCount}
        onHistory={(type, record) => setViewingHistory({ type, record })}
      />

      {viewingHistory && (
        <CorrectionHistoryModal
          type={viewingHistory.type}
          record={viewingHistory.record}
          title={viewingHistory.type === 'LEAVE'
            ? `${viewingHistory.record.leave_type} · ${viewingHistory.record.inclusive_dates || ''}`
            : viewingHistory.type === 'TARDY'
              ? `Tardy · ${viewingHistory.record.period_text || ''}`
              : `Monetization · ${viewingHistory.record.period_text || ''}`}
          onClose={() => setViewingHistory(null)}
        />
      )}

      {editing?.kind === 'leave' && (
        <EncodeLeaveModal
          employee={editing.employee}
          onClose={() => setEditing(null)}
          onSuccess={refreshAll}
          edit={{
            id: editing.record.id,
            initial: {
              leave_type: editing.record.leave_type,
              date_from: toDateInputValue(editing.record.date_from),
              date_to: toDateInputValue(editing.record.date_to),
              inclusive_dates: editing.record.inclusive_dates || '',
              num_days: Number(editing.record.num_days),
              reason: editing.record.reason || ''
            },
            note: editing.record.status === 'Approved'
              ? approvedNote(editing.record)
              : 'This leave is still pending. No leave credits are deducted until it is approved.',
            onSave: (details) => editing.record.status === 'Approved'
              ? editApprovedLeave(editing.record, details)
              : editPendingLeave(editing.record, details),
            onCancel: () => cancelLeave(editing.record)
          }}
        />
      )}

      {editing?.kind === 'tardy' && (
        <EquivalentDayModal
          employee={editing.employee}
          onClose={() => setEditing(null)}
          onSuccess={refreshAll}
          edit={{
            initial: editing.record,
            note: 'When you save, the old deduction is returned and the new one is deducted. The VL balance shown already includes the returned days.',
            onSave: (details) => editTardy(editing.record, details)
          }}
        />
      )}

      {editing?.kind === 'monetize' && (
        <MonetizeModal
          employee={editing.employee}
          onClose={() => setEditing(null)}
          onSuccess={refreshAll}
          edit={{
            initial: { ...parseMonetizationPeriod(editing.record.period_text), vl_days: editing.record.vl, sl_days: editing.record.sl },
            note: `When you save, VL ${editing.record.vl} / SL ${editing.record.sl} is returned and the new days are monetized. Both will show on the leave card. The balance shown already includes the returned days.`,
            onSave: (values) => editMonetization(editing.record, values)
          }}
        />
      )}

    </div>
  );
};

export default Leaves;
