import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { guardIssues } from './CreditGuard';
import './monthlyCreditsSection.css';

// Employee Management: wraps the credits reminder + Generate Monthly Credits panel so the admin can
// minimize them while working in the employee list. UI only: the wrapped panels, their checks and the
// Generate confirmation are unchanged. The choice is remembered on this computer (starts maximized).

const STORAGE_KEY = 'elrms.employees.creditsMinimized';
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const readMinimized = () => {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
};

// Small status chip shown in the header, so the state is visible even when minimized.
const statusOf = (audit, precheck) => {
  if (!audit) return { tone: 'muted', text: 'Checking…' };
  if (audit.pendingRollover) return { tone: 'muted', text: 'Rollover required' };
  if (audit.pendingAccrual === false) return { tone: 'done', text: 'Generated' };
  const issues = guardIssues(audit, precheck);
  if (issues?.pending > 0) return { tone: 'warn', text: `${issues.pending} pending ${issues.pending === 1 ? 'leave' : 'leaves'}` };
  if (issues?.early && precheck && !precheck.isFutureMonth) {
    const daysLeft = precheck.windowStartDay - Number(String(precheck.today).slice(8, 10));
    if (daysLeft > 0) return { tone: 'info', text: `in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}` };
  }
  return { tone: 'info', text: 'Ready to generate' };
};

const MonthlyCreditsSection = ({ audit, precheck, children }) => {
  const [minimized, setMinimized] = useState(readMinimized);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, minimized ? '1' : '0'); } catch { /* storage unavailable: keep in memory */ }
  }, [minimized]);

  const month = Number(audit?.month);
  const period = month >= 1 && month <= 12 ? `${SHORT_MONTHS[month - 1]} ${audit.year}` : null;
  const status = statusOf(audit, precheck);
  const toggle = () => setMinimized(m => !m);

  return (
    <section className={`mcs${minimized ? ' is-minimized' : ''}`} aria-label="Monthly credits">
      <div className="mcs-bar">
        {/* clicking the heading also toggles (mouse shortcut); the button on the right is the accessible control */}
        <div className="mcs-heading" onClick={toggle}>
          <span className="mcs-title">Monthly Credits{period ? <span className="mcs-period"> · {period}</span> : null}</span>
          <span className={`mcs-chip is-${status.tone}`}>{status.text}</span>
        </div>
        <button
          type="button"
          className="mcs-toggle"
          onClick={toggle}
          aria-expanded={!minimized}
          aria-controls="mcs-body"
          title={minimized ? 'Show the monthly credits panel' : 'Minimize the monthly credits panel'}
        >
          {minimized ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
          <span>{minimized ? 'Show' : 'Minimize'}</span>
        </button>
      </div>

      <div id="mcs-body" className="mcs-body" inert={minimized ? true : undefined} aria-hidden={minimized || undefined}>
        <div className="mcs-inner">{children}</div>
      </div>
    </section>
  );
};

export default MonthlyCreditsSection;
