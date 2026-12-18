import React from 'react';
import { Lock } from 'lucide-react';

// Shown in the Action cell instead of a button for records from a closed month.
// Plain text, not a control: there is nothing to click. The server still enforces the lock.
const MonthClosedNote = () => (
  <span
    title="This month is closed"
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      fontSize: '0.7rem',
      fontWeight: 600,
      color: '#94a3b8',
      whiteSpace: 'nowrap',
      userSelect: 'none'
    }}
  >
    <Lock size={12} aria-hidden="true" />
    Month closed
  </span>
);

export default MonthClosedNote;
