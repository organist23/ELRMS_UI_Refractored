import React from 'react';
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Employees from './pages/Employees';
import Leaves from './pages/Leaves';
import History from './pages/Ledger';
import Login from './pages/Login';
import LeaveCardReport from './pages/LeaveCardReport';
import LedgerSummary from './pages/LedgerSummary';
import Settings from './pages/Settings';

import { NotificationProvider } from './context/NotificationContext';
import api, { authHeader } from './utils/api';

const App = () => {
  const [user, setUser] = React.useState(JSON.parse(localStorage.getItem('admin_user')));

  const handleLogin = (userData) => {
    localStorage.setItem('admin_user', JSON.stringify(userData));
    setUser(userData);
  };

  const handleLogout = () => {
    // end the session on the server too (best effort); the token is read now, before it is removed
    api.post('/logout', null, { headers: authHeader() }).catch(() => {});
    localStorage.removeItem('admin_user');
    setUser(null);
  };

  return (
    <NotificationProvider>
      <Router>
        <Routes>
          <Route path="/login" element={!user ? <Login onLogin={handleLogin} /> : <Navigate to="/" />} />
          
          <Route element={user ? <Layout onLogout={handleLogout} /> : <Navigate to="/login" />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/employees" element={<Employees />} />
            <Route path="/leaves" element={<Leaves />} />
            <Route path="/history" element={<History />} />
            <Route path="/ledger-summary" element={<LedgerSummary />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/employees/:id/leave-card" element={<LeaveCardReport />} />
          </Route>
        </Routes>
      </Router>
    </NotificationProvider>
  );
};

export default App;
