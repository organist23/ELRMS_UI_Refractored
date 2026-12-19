import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import api from '../utils/api';
import { Printer, ChevronLeft, Calendar, FileText, Download, FilePlus, Clock, ChevronDown, Banknote } from 'lucide-react';
import './leaveCardReport.css';
import EncodeLeaveModal from '../components/modals/EncodeLeaveModal';
import EquivalentDayModal from '../components/modals/EquivalentDayModal';
import MonetizeModal from '../components/modals/MonetizeModal';

const LeaveCardReport = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation(); // carries the Employees view to restore on "Back to Employees"
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(new Date().getFullYear());
  const [availableYears, setAvailableYears] = useState([]);
  const printRef = useRef();

  // Shortcut to the same Encode Leave form the Employees page opens (same modal, same server checks).
  // It gets the same employee record the Employees page uses (active employees only, with live
  // balances) and the same rollover lock from /system/audit. Read-only until the form is submitted.
  const [encodeEmp, setEncodeEmp] = useState(null);
  const [audit, setAudit] = useState(null);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  // Same shortcuts for the Employees page's 'Deduct For Tardy' and 'Monetize VL / SL' (same forms, same lock)
  const [isTardyModalOpen, setIsTardyModalOpen] = useState(false);
  const [isMonetizeModalOpen, setIsMonetizeModalOpen] = useState(false);

  const fetchEncodeContext = async () => {
    try {
      const [{ data: auditData }, { data: list }] = await Promise.all([
        api.get('/system/audit'),
        api.get('/employees', { params: { page: 1, limit: 100000, search: id } }),
      ]);
      setAudit(auditData);
      setEncodeEmp((list.data || []).find(e => String(e.id) === String(id)) || null);
    } catch (err) {
      setEncodeEmp(null); // no shortcut if it cannot be checked; the Employees page still works
    }
  };

  useEffect(() => {
    fetchEncodeContext();
  }, [id]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: reportData } = await api.get(`/employees/${id}/leave-card/${year}`);
      setData(reportData);

      // Also fetch archive to see available years
      const { data: history } = await api.get(`/employees/${id}/yearly-history`);
      const yearsSet = new Set([new Date().getFullYear()]);
      history.forEach(h => {
        yearsSet.add(h.year);
        yearsSet.add(h.year + 1);
      });
      setAvailableYears(Array.from(yearsSet).sort((a, b) => b - a));

    } catch (err) {
      console.error('Error fetching leave card', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [id, year]);

  const handlePrint = () => {
    window.print();
  };

  const handleExportPDF = () => {
    if (window.electronAPI && window.electronAPI.exportPDF) {
      window.electronAPI.exportPDF();
    } else {
      // Fallback for standard browser
      window.print();
    }
  };

  if (loading) return <div className="loading-state">Loading Leave Card...</div>;
  if (!data) return <div className="error-state">Error loading report data.</div>;

  const { employee, rows, startingBalance, privilegeRows } = data;

  return (
    <div className="fade-in">
      {/* Action Bar (Hidden on Print) */}
      <div className="no-print flex-between mb-32 lc-topbar">
        <div className="flex items-center gap-12">
          <button className="btn-secondary flex items-center gap-10" onClick={() => navigate('/employees', { state: { restoreEmployeesView: location.state?.employeesView } })}>
            <ChevronLeft size={18} /> Back to Employees
          </button>
          <button className="btn-secondary flex items-center gap-10" onClick={() => navigate('/leaves')} title="Open the Approval Queue">
            <Clock size={18} /> Approval Queue
          </button>
        </div>

        <div className="flex items-center gap-16 lc-actions">
          {encodeEmp && (
            <button
              className="btn-primary flex items-center gap-10"
              style={{ opacity: audit?.pendingRollover ? 0.6 : 1, cursor: audit?.pendingRollover ? 'not-allowed' : 'pointer' }}
              onClick={() => !audit?.pendingRollover && setIsLeaveModalOpen(true)}
              title={audit?.pendingRollover ? "Rollover Required" : "Encode Leave"}
            >
              {audit?.pendingRollover ? "Rollover Required..." : (
                <>
                  <FilePlus size={18} /> Encode Leave Application
                </>
              )}
            </button>
          )}
          {encodeEmp && (
            <button
              className="btn-secondary flex items-center gap-10 lc-short-btn"
              style={{ opacity: audit?.pendingRollover ? 0.6 : 1, cursor: audit?.pendingRollover ? 'not-allowed' : 'pointer' }}
              onClick={() => !audit?.pendingRollover && setIsTardyModalOpen(true)}
              title={audit?.pendingRollover ? "Rollover Required" : "Deduct For Tardy: deduct an equivalent day from VL"}
            >
              <Clock size={16} /> Tardy
            </button>
          )}
          {encodeEmp && (
            <button
              className="btn-secondary flex items-center gap-10 lc-short-btn"
              style={{ opacity: audit?.pendingRollover ? 0.6 : 1, cursor: audit?.pendingRollover ? 'not-allowed' : 'pointer' }}
              onClick={() => !audit?.pendingRollover && setIsMonetizeModalOpen(true)}
              title={audit?.pendingRollover ? "Rollover Required" : "Monetize VL / SL credits"}
            >
              <Banknote size={16} /> Monetize
            </button>
          )}

          <label className="lc-year-picker" title="Choose the leave card year">
            <Calendar size={18} className="lc-year-icon" aria-hidden="true" />
            <select
              aria-label="Leave card year"
              value={year}
              onChange={(e) => setYear(parseInt(e.target.value))}
            >
              {availableYears.map(y => <option key={y} value={y}>Year {y}</option>)}
            </select>
            <ChevronDown size={16} className="lc-year-chevron" aria-hidden="true" />
          </label>

          <button className="btn-primary flex items-center gap-10" onClick={handlePrint}>
            <Printer size={18} /> Print Report
          </button>

          <button 
            className="btn-export" 
            onClick={handleExportPDF}
          >
            <Download size={18} /> Export PDF
          </button>
        </div>
      </div>

      {/* The MAIN Leave Card (A4 Container) */}
      <div className="leave-card-print-container" ref={printRef}>
        <div className="report-header text-center mb-40">
          <h2 className="font-bold text-primary mb-4" style={{ letterSpacing: '0.05em', textTransform: 'uppercase' }}>Employee's Leave Card</h2>
        </div>

        {/* Employee Info Box - Official Layout (3 rows, 6 columns) */}
        <div className="report-info-grid mb-32">
          {/* Row 1 */}
          <div className="info-label-box">Name</div>
          <div className="info-value-box">{employee.full_name}</div>
          <div className="info-label-box">Civil Status</div>
          <div className="info-value-box">{employee.civil_status}</div>
          <div className="info-label-box">GSIS POLICY NO.</div>
          <div className="info-value-box">{employee.gsis_policy || 'N/A'}</div>

          {/* Row 2 */}
          <div className="info-label-box">Position</div>
          <div className="info-value-box">{employee.position}</div>
          <div className="info-label-box">Entrance of Duty</div>
          <div className="info-value-box">{new Date(employee.entrance_of_duty).toLocaleDateString()}</div>
          <div className="info-label-box">TIN</div>
          <div className="info-value-box">{employee.tin || 'N/A'}</div>

          {/* Row 3 */}
          <div className="info-label-box">Status</div>
          <div className="info-value-box">{employee.status}</div>
          <div className="info-label-box">Office</div>
          <div className="info-value-box">{employee.office}</div>
          <div className="info-label-box">EID</div>
          <div className="info-value-box">{employee.id}</div>
        </div>

        {/* The Card Table */}
        <div className="leave-card-table-wrapper">
          <table className="leave-card-table">
            <thead>
              <tr className="main-header">
                <th rowSpan="2" style={{ width: '12%' }}>Period</th>
                <th rowSpan="2" style={{ width: '20%' }}>Particular</th>
                <th colSpan="4" className="vacation-header">Vacation Leave</th>
                <th colSpan="4" className="sick-header">Sick Leave</th>
                <th rowSpan="2" style={{ width: '15%' }}>Remarks</th>
              </tr>
              <tr className="sub-header">
                <th>Earned</th>
                <th>Absence w/ Pay</th>
                <th className="balance-header">Balance</th>
                <th>LV w/o Pay</th>
                <th>Earned</th>
                <th>Absence w/ Pay</th>
                <th className="balance-header">Balance</th>
                <th>LV w/o Pay</th>
              </tr>
            </thead>
            <tbody>
              {/* Transaction Rows */}
              {rows && rows.map((row, idx) => {
                const formatNum = (num) => {
                  if (num === null || num === undefined || Number(num) === 0) return '';
                  return Number(num).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 3 });
                };

                const formatBalance = (num) => {
                  if (num === null || num === undefined) return '0.000';
                  return Number(num).toFixed(3);
                };

                const isSpecialRow = row.particulars?.includes('Monthly Credit') || row.particulars?.includes('UNDO APPROVAL');

                return (
                  <tr key={idx}>
                    <td className="text-center">{row.period_text || ''}</td>
                    <td className="text-small">{isSpecialRow ? '' : (row.particulars || '')}</td>
                    <td className="text-center">{formatNum(row.vl?.earned)}</td>
                    <td className="text-center">{formatNum(row.vl?.deduct_w_pay)}</td>
                    <td className="text-center balance-cell">{formatBalance(row.vl?.balance)}</td>
                    <td className="text-center">{formatNum(row.vl?.deduct_wo_pay)}</td>
                    <td className="text-center">{formatNum(row.sl?.earned)}</td>
                    <td className="text-center">{formatNum(row.sl?.deduct_w_pay)}</td>
                    <td className="text-center balance-cell">{formatBalance(row.sl?.balance)}</td>
                    <td className="text-center">{formatNum(row.sl?.deduct_wo_pay)}</td>
                    <td className="text-small">{isSpecialRow ? row.particulars : (row.remarks || '')}</td>
                  </tr>
                );
              })}

              {/* Fill remaining space for professional look if printed */}
              {[...Array(Math.max(0, 12 - rows.length))].map((_, i) => (
                <tr key={`empty-${i}`} className="empty-row">
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* The PRIVILEGE Leave Card (Second Card) */}
      <div className="leave-card-print-container" style={{ marginTop: '40px', minHeight: 'auto' }}>
        <div className="report-header text-center mb-32">
          <h2 className="font-bold text-primary mb-4" style={{ letterSpacing: '0.05em', textTransform: 'uppercase' }}>Privilege Leave Card</h2>
          <p className="text-small text-muted font-bold" style={{ textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Special • Force • Wellness • Solo Parent {employee.sex === 'Female' ? '• Maternity • Special Benefits (Women)' : '• Paternity'}
          </p>
        </div>

        {/* Privilege Allocations Summary */}
        <div className="flex gap-16 mb-24">
          {/* Utility to clean numbers safely */}
          {(() => {
            const clean = (val) => {
              if (val === undefined || val === null) return '0';
              // Convert string "1.000" to number 1
              const num = Number(parseFloat(val));
              if (isNaN(num)) return '0';
              // Remove trailing zeros
              return parseFloat(num.toFixed(3)).toString();
            };
            // Debug log to catch any schema mismatches
            console.log('Report Data Check:', {
              special: employee?.special_leave,
              force: employee?.force_leave
            });
            const cp = data.closingPrivileges;
            return (
              <>
                <div className="privilege-summary-box">
                  <span className="label">Special</span>
                  <span className="value">{clean(cp ? cp.special_leave : employee?.special_leave)} / 3</span>
                </div>
                <div className="privilege-summary-box">
                  <span className="label">Force</span>
                  <span className="value">{clean(cp ? cp.force_leave : employee?.force_leave)} / 5</span>
                </div>
                <div className="privilege-summary-box">
                  <span className="label">Wellness</span>
                  <span className="value">{clean(cp ? cp.wellness_leave : employee?.wellness_leave)} / 5</span>
                </div>
                <div className="privilege-summary-box">
                  <span className="label">Solo Parent</span>
                  <span className="value">{clean(cp ? cp.solo_parent_leave : employee?.solo_parent_leave)} / 7</span>
                </div>
                {employee.sex === 'Female' && (
                  <div className="privilege-summary-box">
                    <span className="label">Maternity</span>
                    <span className="value">{clean(cp ? cp.maternity_leave : employee?.maternity_leave)} / 105</span>
                  </div>
                )}
                {employee.sex === 'Female' && (
                  <div className="privilege-summary-box">
                    <span className="label">Sp. Benefits (Women)</span>
                    <span className="value">{clean(cp ? cp.special_benefits_for_women : employee?.special_benefits_for_women)} / 30</span>
                  </div>
                )}
                {employee.sex === 'Male' && (
                  <div className="privilege-summary-box">
                    <span className="label">Paternity</span>
                    <span className="value">{clean(cp ? cp.paternity_leave : employee?.paternity_leave)} / 7</span>
                  </div>
                )}
              </>
            );
          })()}
        </div>

        <div className="leave-card-table-wrapper">
          <table className="leave-card-table">
            <thead>
              <tr className="main-header">
                <th style={{ width: '20%' }}>Period</th>
                <th style={{ width: '35%' }}>Particular</th>
                <th style={{ width: '20%' }}>Absence w/ Pay</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {privilegeRows && privilegeRows.length > 0 ? privilegeRows.map((row, idx) => (
                <tr key={idx}>
                  <td className="text-center">{row.period_text}</td>
                  <td className="font-bold" style={{ fontSize: '0.7rem' }}>{row.particulars}</td>
                  <td className="text-center font-bold" style={{ color: 'var(--primary)', fontSize: '0.9rem' }}>{row.absence_w_pay}</td>
                  <td className="text-small">{row.remarks}</td>
                </tr>
              )) : (
                <tr className="empty-row">
                  <td colSpan="4" className="text-center text-muted" style={{ padding: '32px' }}>No privilege leave withdrawals recorded for this year.</td>
                </tr>
              )}

              {/* Visual fillers */}
              {[...Array(Math.max(0, 5 - (privilegeRows?.length || 0)))].map((_, i) => (
                <tr key={`empty-p-${i}`} className="empty-row">
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <style dangerouslySetInnerHTML={{
        __html: `
        .btn-export {
          background-color: #1e293b;
          color: white;
          border: 1.5px solid #1e293b;
          padding: 12px 24px;
          border-radius: 8px;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          font-size: 0.875rem;
          transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
        }

        .btn-export:hover {
          background-color: #334155;
          border-color: #334155;
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
        }

        .leave-card-print-container {
          background: white;
          padding: 60px;
          border-radius: 8px;
          box-shadow: 0 4px 20px rgba(0,0,0,0.05);
          width: 100%;
          color: #000;
        }

        .report-info-grid {
          display: grid;
          grid-template-columns: 14% 23% 14% 23% 14% 12%;
          border-left: 1.5px solid #000;
          border-top: 1.5px solid #000;
          width: 100%;
          box-sizing: border-box;
        }

        .report-info-grid * {
          box-sizing: border-box;
        }

        .info-label-box {
          padding: 6px 8px;
          border-right: 1.5px solid #000;
          border-bottom: 1.5px solid #000;
          font-size: 0.6rem;
          font-weight: 700;
          text-transform: uppercase;
          color: #333;
          background: #fafafa;
          display: flex;
          align-items: center;
          white-space: nowrap;
          overflow: hidden;
        }

        .info-value-box {
          padding: 6px 8px;
          border-right: 1.5px solid #000;
          border-bottom: 1.5px solid #000;
          font-size: 0.8rem;
          font-weight: 700;
          color: #000;
          display: flex;
          align-items: center;
          text-transform: uppercase;
          word-break: break-word;
          min-height: 32px;
        }

        .leave-card-table-wrapper {
          width: 100%;
          border: 1.5px solid #000;
        }

        .leave-card-table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
        }

        .leave-card-table th, .leave-card-table td {
          border: 1px solid #000;
          padding: 6px 4px;
          font-size: 0.75rem;
        }

        .main-header th {
          background: #fff;
          text-transform: uppercase;
          font-weight: 800;
          font-size: 0.7rem;
        }

        .sub-header th {
          font-size: 0.6rem;
          font-weight: 700;
          padding: 4px;
        }

        .vacation-header { color: #c2410c; }
        .sick-header { color: #15803d; }

        .leave-card-table th.balance-header {
          background: #fffbeb !important; /* amber-50 */
          border-left: 2px solid #000;
          border-right: 2px solid #000;
        }

        .balance-cell {
          background-color: #fffbeb !important; /* amber-50 */
          font-weight: 800;
          border-left: 1.5px solid #000 !important;
          border-right: 1.5px solid #000 !important;
        }

        .empty-row td {
          height: 30px;
        }

        .privilege-summary-box {
          flex: 1;
          background: #f8fafc;
          border: 1.5px solid #000;
          padding: 10px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
        }

        .privilege-summary-box .label {
          font-size: 0.55rem;
          font-weight: 800;
          text-transform: uppercase;
          color: #64748b;
          letter-spacing: 0.1em;
          margin-bottom: 2px;
        }

        .privilege-summary-box .value {
          font-size: 1rem;
          font-weight: 900;
          color: #000;
        }

        @media print {
          @page { 
            size: A4 landscape; 
            margin: 5mm; 
          }
          body { 
            background: none !important; 
            padding: 0 !important;
            margin: 0 !important;
          }
          /* Completely hide other dashboard elements like Sidebar/Navbar */
          nav, aside, .sidebar, .navbar, .no-print { 
            display: none !important; 
          }
          
          .fade-in { padding: 0 !important; margin: 0 !important; }
          
          .leave-card-print-container {
            width: 287mm !important; /* Maximized width for landscape */
            margin: 0 auto !important;
            padding: 10px !important;
            box-shadow: none !important;
            border: 1px solid #eee !important;
            border-radius: 0 !important;
            display: block !important;
          }
          
          /* Prevent any accidental blank pages between the two cards */
          .leave-card-print-container + .leave-card-print-container {
            margin-top: 10mm !important;
            page-break-before: always;
          }

          body * { visibility: hidden; }
          .leave-card-print-container, .leave-card-print-container * {
            visibility: visible !important;
          }
        }
      `}} />

      {isLeaveModalOpen && encodeEmp && (
        <EncodeLeaveModal
          employee={encodeEmp}
          onClose={() => setIsLeaveModalOpen(false)}
          onSuccess={() => { fetchData(); fetchEncodeContext(); }}
        />
      )}
      {isTardyModalOpen && encodeEmp && (
        <EquivalentDayModal
          employee={encodeEmp}
          onClose={() => setIsTardyModalOpen(false)}
          onSuccess={() => { fetchData(); fetchEncodeContext(); }}
        />
      )}
      {isMonetizeModalOpen && encodeEmp && (
        <MonetizeModal
          employee={encodeEmp}
          onClose={() => setIsMonetizeModalOpen(false)}
          onSuccess={() => { fetchData(); fetchEncodeContext(); }}
        />
      )}
    </div>
  );
};

export default LeaveCardReport;
