import React from 'react';
import { Search, Users, X } from 'lucide-react';
import Pagination from '../Pagination';

// Employee Management: left card with search box, employee table and pager.
const EmployeeList = ({ search, setSearch, debouncedSearch, filtered, employees, totalEmployees, selectedEmp, setSelectedEmp, onOpenLeaveCard, currentPage, setCurrentPage, totalPages, loading }) => (
  <div className="premium-card">
    <div className="form-group mb-24">
      <div style={{ position: 'relative' }}>
        <Search size={18} className="search-icon" />
        <input
          type="text"
          className="input-field"
          style={{ paddingLeft: '44px', paddingRight: search ? '40px' : '16px' }}
          placeholder="Search by ID, Name, Position, Office, Status..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {search && (
          <button
            type="button"
            className="search-clear-btn"
            onClick={() => setSearch('')}
            title="Clear search"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>

    <div className="data-table-container">
      <table className="data-table emp-table">
        <colgroup>
          <col className="emp-col-id" />
          <col className="emp-col-name" />
          <col className="emp-col-position" />
          <col className="emp-col-office" />
          <col className="emp-col-status" />
        </colgroup>
        <thead>
          <tr>
            <th>EID</th>
            <th>Full Name</th>
            <th>Position</th>
            <th>Office</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 ? (
            <tr>
              <td colSpan="5" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-light)' }}>
                <div className="flex flex-col items-center gap-12">
                  <Users size={32} style={{ opacity: 0.2 }} />
                  <span>No employees found {debouncedSearch ? `matching "${debouncedSearch}"` : ''}</span>
                </div>
              </td>
            </tr>
          ) : (
            filtered.map(emp => (
              <tr
                key={emp.id}
                onClick={() => setSelectedEmp(emp)}
                onDoubleClick={onOpenLeaveCard ? () => { window.getSelection()?.removeAllRanges(); onOpenLeaveCard(emp); } : undefined}
                title={onOpenLeaveCard ? 'Click to select · Double-click to open the leave card' : undefined}
                className={`clickable-row emp-row${selectedEmp?.id === emp.id ? ' is-selected' : ''}`}
              >
                <td className="emp-cell emp-id" title={emp.id}>{emp.id}</td>
                <td className="emp-cell emp-name" title={emp.full_name}>{emp.full_name}</td>
                <td className="emp-cell emp-meta" title={emp.position}>{emp.position}</td>
                <td className="emp-cell emp-meta" title={emp.office}>{emp.office}</td>
                <td className="emp-cell"><span className="badge badge-approved emp-badge">{emp.status}</span></td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>

    {/* Pagination Controls */}
    <Pagination page={currentPage} totalPages={totalPages} loading={loading} setPage={setCurrentPage}>
      Showing {employees.length} of {totalEmployees} employees
    </Pagination>
  </div>
);

export default EmployeeList;
