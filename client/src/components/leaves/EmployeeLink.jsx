import React from 'react';
import { useNavigate } from 'react-router-dom';
import './pendingTable.css';

// Employee name that opens their leave card (navigation only).
const EmployeeLink = ({ leave }) => {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className="queue-emp-link"
      onClick={() => navigate(`/employees/${encodeURIComponent(leave.employee_id)}/leave-card`)}
      title={`Open ${leave.full_name}'s leave card`}
    >
      {leave.full_name}
    </button>
  );
};

export default EmployeeLink;
