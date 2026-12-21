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

// Is the login saved on this computer still valid? Closing the app ends every session, so it usually is not.
// Any small request that needs a login will do: the server answers 401 when the session has ended.
// While the server is still starting there is no answer, so it is asked again for a few seconds.
const savedLoginIsValid = async () => {
  for (const start = Date.now(); Date.now() - start < 5000;) {
    try {
      // validateStatus: a 401 is an answer here, so the page is not reloaded as in utils/api.js
      const { status } = await api.get('/leaves/filing-status', { validateStatus: () => true, timeout: 3000 });
      return status !== 401;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  return false;
};

const App = () => {
  const [user, setUser] = React.useState(JSON.parse(localStorage.getItem('admin_user')));
  // A saved login is checked before any page is shown, so the dashboard does not flash before the login screen
  const [checking, setChecking] = React.useState(!!user);

  React.useEffect(() => {
    if (!checking) return;
    let current = true;
    savedLoginIsValid().then((valid) => {
      if (!current) return;
      if (!valid) {
        localStorage.removeItem('admin_user');
        setUser(null);
      }
      setChecking(false);
    });
    return () => { current = false; };
  }, []);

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

  if (checking) return null; // only the plain background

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
