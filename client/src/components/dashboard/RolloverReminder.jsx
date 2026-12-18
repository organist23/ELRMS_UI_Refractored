import React from 'react';
import { CalendarClock, CheckCircle2, Circle } from 'lucide-react';
import './rolloverReminder.css';

// Dashboard: December heads-up for the coming Yearly Rollover (presentation only).
// Shown in December, when no rollover is pending. Reads the audit the Dashboard already loads
// (server month/year) and the pending-approval count; it makes no requests of its own.
const daysUntilNewYear = (year) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const newYear = new Date(year + 1, 0, 1);
  return Math.max(0, Math.round((newYear - today) / 86400000));
};

const RolloverReminder = ({ audit, pendingApproval }) => {
  if (!audit || audit.month !== 12 || audit.pendingRollover) return null;

  const year = audit.year;
  const nextYear = year + 1;
  const days = daysUntilNewYear(year);
  const creditsDone = audit.pendingAccrual === false;
  const approvalsDone = !pendingApproval;

  return (
    <div className="premium-card rr-card" role="note" aria-label="Year-end rollover reminder">
      <div className="rr-icon"><CalendarClock size={18} aria-hidden="true" /></div>
      <div className="rr-body">
        <div className="rr-head">
          <h4 className="rr-title">Year-end rollover coming up</h4>
          <span className="rr-chip">{days === 0 ? 'Tomorrow' : `in ${days} day${days === 1 ? '' : 's'}`}</span>
        </div>
        <p className="rr-text">
          The <strong>{year} → {nextYear}</strong> rollover opens on January 1, {nextYear}. Until it is run in
          Settings, new leaves, tardy deductions, monetization and {nextYear} credits will wait.
        </p>
        <ul className="rr-checklist">
          <li className={creditsDone ? 'is-done' : ''}>
            {creditsDone ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
            December credits {creditsDone ? 'generated' : 'not generated yet'}
          </li>
          <li className={approvalsDone ? 'is-done' : ''}>
            {approvalsDone ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
            {approvalsDone ? 'No pending approvals' : `${pendingApproval} pending approval${pendingApproval === 1 ? '' : 's'} to review`}
          </li>
        </ul>
      </div>
    </div>
  );
};

export default RolloverReminder;
