import React from 'react';
import { Send, CheckCircle2, CalendarClock, CalendarDays } from 'lucide-react';
import { guardIssues } from './CreditGuard';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Shown instead of the Generate box once this month's credits exist, so nobody tries to generate twice.
const CreditsGeneratedNotice = ({ month, year, generatedAt }) => {
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const when = generatedAt ? new Date(generatedAt) : null;
  const whenText = when && !Number.isNaN(when.getTime())
    ? when.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null;
  return (
    <div className="premium-card mb-40 cg-done" role="status">
      <div className="cg-done-icon"><CheckCircle2 size={22} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="cg-done-title">{MONTHS[month - 1]} {year} monthly credits are already generated</div>
        <div className="cg-done-line">
          Every active employee received +1.25 VL and +1.25 SL{whenText ? ` on ${whenText}` : ''}. Generating again is turned off to avoid duplicate credits.
        </div>
        <div className="cg-done-next">
          <CalendarClock size={14} />
          <span>Generate Monthly Credits opens again on <strong>{MONTHS[nextMonth - 1]} 1, {nextYear}</strong>.</span>
        </div>
      </div>
    </div>
  );
};

// Employee Management: "Generate Monthly Credits (1.25)" box (month/year come from the server audit).
const MonthlyCreditsPanel = ({ accrualMonth, accrualYear, isGenerating, audit, precheck, handleGenerateCredits }) => {
  if (audit && audit.pendingAccrual === false) {
    return <CreditsGeneratedNotice month={Number(audit.month)} year={Number(audit.year)} generatedAt={audit.generatedAt} />;
  }
  const checking = !audit; // wait for the server to say whether this month is still open
  return (
  <div className="mc-panel mb-40">
    {/* Label */}
    <div className="mc-label">
      <span className="mc-icon" aria-hidden="true"><Send size={16} /></span>
      <div className="mc-text">
        <span className="mc-title">Generate Monthly Credits (1.25)</span>
        {audit?.pendingRollover && (
          <span className="mc-hint">
            Run the Yearly Rollover in Settings → Database first.
          </span>
        )}
      </div>
    </div>

    {/* Period + Button */}
    <div className="mc-actions">

      {/* Credit period (read-only, from the server audit) */}
      <div className="mc-period" title="Credit period (month / year)">
        <CalendarDays size={14} aria-hidden="true" className="mc-period-icon" />
        <label className="mc-sr" htmlFor="mc-month">Month</label>
        <input
          id="mc-month"
          type="number"
          className="mc-period-input"
          style={{ width: '28px' }}
          value={accrualMonth}
          readOnly
        />

        <span className="mc-period-sep" aria-hidden="true">/</span>

        <label className="mc-sr" htmlFor="mc-year">Year</label>
        <input
          id="mc-year"
          type="number"
          className="mc-period-input"
          style={{ width: '44px' }}
          value={accrualYear}
          readOnly
        />
      </div>

      <button
        className={`btn-primary${guardIssues(audit, precheck) && !isGenerating && !audit?.pendingRollover ? ' cg-attention' : ''}`}
        style={{
          height: '36px',
          padding: '0 18px',
          fontSize: '0.8125rem',
          whiteSpace: 'nowrap',
          opacity: (checking || isGenerating || audit?.pendingRollover) ? 0.5 : 1,
          cursor: (checking || isGenerating || audit?.pendingRollover) ? 'not-allowed' : 'pointer'
        }}
        onClick={handleGenerateCredits}
        disabled={checking || isGenerating || audit?.pendingRollover}
      >
        {checking ? 'Checking...' : audit?.pendingRollover ? 'Rollover Required First' : (isGenerating ? 'Generating...' : 'Confirm Generate')}
      </button>
    </div>
  </div>
  );
};

export default MonthlyCreditsPanel;
