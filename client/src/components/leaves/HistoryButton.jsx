import React from 'react';
import { History } from 'lucide-react';

// "History (n)" link in the Approval Queue lists, shown only for records that were corrected.
const HistoryButton = ({ count, onClick }) => {
  if (!count) return null;
  return (
    <button type="button" className="queue-history-btn" onClick={onClick} title="Show the correction history">
      <History size={12} aria-hidden="true" />
      History ({count})
    </button>
  );
};

export default HistoryButton;
