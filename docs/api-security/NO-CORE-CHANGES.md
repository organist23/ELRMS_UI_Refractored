# Proof: leave, credit, ledger and rollover logic did not change

**Feature:** [README.md](README.md) · **Branch:** `security/api-auth` · **Baseline:** `main` at `fbf42ef`

You approved changes to protected files for this (server entry, login route, client API and app shell).
This page shows exactly what changed and that nothing else did.

## Summary

| Check | Result |
|---|---|
| Tracked files | 97; **90 byte-identical** to `main`; 6 changed, 1 new (`server/helpers/auth.js`) |
| Business rules: leaves, credits, ledger, leave card, closed month, rollover | **Unchanged, byte-identical** (`server/routes/leaves.js`, `accrual.js`, `tardy.js`, `monetization.js`, `employees.js`, `ledger.js`, `leaveCard.js`, `stats.js`, `system.js`, all `server/helpers/*` except the new `auth.js`) |
| Database schema, migrations | Unchanged, byte-identical; no new table (sessions are in memory) |
| Answers of the API | The 19 read requests the app makes answer **identically** before and after (with a session) |
| Login check itself (bcrypt compare) and password hashing on reset | Unchanged lines |
| Screens | Unchanged except the Recovery Code field and one sentence on the Forgot Password form |
| New dependencies | None |

## 1. Files byte-identical to `main`

```
same  7c5c35ec02  server/routes/leaves.js
same  bae683b1c3  server/routes/accrual.js
same  fe07527270  server/routes/tardy.js
same  ea7b030d74  server/routes/monetization.js
same  019d26d627  server/routes/employees.js
same  8f8ec5db55  server/routes/ledger.js
same  07fbe45594  server/routes/leaveCard.js
same  a7d0a0a442  server/routes/stats.js
same  763bb42422  server/routes/system.js
same  584aa118cc  server/helpers/closedMonth.js
same  a46010c920  server/helpers/leaveCard.js
same  c947bd7c5d  server/helpers/ledger.js
same  a5f1ba25d9  server/helpers/leaveTypes.js
same  a0e9503b58  server/helpers/migrations.js
same  0df619c9fa  server/helpers/rolloverGuard.js
same  1d799a1be2  server/db.js
same  c951a00c29  server/dbConfig.js
same  dc7959856e  server/schema.sql
same  82add05d8a  server/constants.js
same  54840094bd  main.js
same  a4ea3472e8  preload.js
same  b81299f92e  package.json
same  95a33db8dd  client/package.json
same  c001ade0bb  client/src/context/NotificationContext.jsx
same  84b7dd4b21  client/src/pages/Employees.jsx
same  f61723e788  client/src/pages/Leaves.jsx
same  eb291acce6  client/src/pages/Dashboard.jsx
same  00e963b701  client/src/components/employees/CreditGuard.jsx
```

## 2. Every changed line in the server

```diff
new file mode 100644
--- /dev/null
+++ b/server/helpers/auth.js
@@ -0,0 +1,101 @@
+// API security: login sessions, the auth check for every API request, login/reset attempt limits
+// and the recovery code check. See docs/api-security/README.md.
+//
+// Sessions live in this server's memory only (no database table): restarting the server (closing
+// the app) ends every session, so the admin logs in again when the app starts.
+const crypto = require('crypto');
+
+const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;   // a session ends after 8 hours without any request
+const MAX_FAILED = 5;                          // wrong attempts allowed ...
+const LOCK_MS = 5 * 60 * 1000;                 // ... before a 5-minute pause
+
+const sessions = new Map();   // token -> { username, lastSeen }
+const failures = new Map();   // key -> { count, lockedUntil }
+
+// Requests that work without a session: logging in, the database check on the login screen, and
+// the password reset (which is protected by the recovery code instead).
+const PUBLIC = new Set(['POST /api/login', 'GET /api/ping', 'PUT /api/auth/reset-password']);
+
+function createSession(username) {
+    const token = crypto.randomBytes(32).toString('hex');
+    sessions.set(token, { username, lastSeen: Date.now() });
+    return token;
+}
+
+function endSession(token) {
+    sessions.delete(token);
+}
+
+function endAllSessions() {
+    sessions.clear();
+}
+
+function tokenOf(req) {
+    const header = req.get('authorization') || '';
+    const match = header.match(/^Bearer ([a-f0-9]{64})$/i);
+    return match ? match[1] : null;
+}
+
+// Express middleware, mounted before all routes in index.js.
+function requireAuth(req, res, next) {
+    if (req.method === 'OPTIONS') return next();             // CORS preflight
+    if (PUBLIC.has(`${req.method} ${req.path}`)) return next();
+    const token = tokenOf(req);
+    const session = token && sessions.get(token);
+    if (!session || Date.now() - session.lastSeen > SESSION_IDLE_MS) {
+        if (token) sessions.delete(token);
+        return res.status(401).json({ error: 'Your session has ended. Please log in again.' });
+    }
+    session.lastSeen = Date.now();
+    req.adminUser = session.username;
+    next();
+}
+
+// Attempt limit (login and password reset). `key` is e.g. "login:admin".
+function lockedFor(key) {
+    const f = failures.get(key);
+    if (!f || !f.lockedUntil) return 0;
+    const left = f.lockedUntil - Date.now();
+    if (left <= 0) { failures.delete(key); return 0; }
+    return Math.ceil(left / 60000);
+}
+
+function recordFailure(key) {
+    const f = failures.get(key) || { count: 0, lockedUntil: 0 };
+    f.count += 1;
+    if (f.count >= MAX_FAILED) { f.lockedUntil = Date.now() + LOCK_MS; f.count = 0; }
+    failures.set(key, f);
+}
+
+function clearFailures(key) {
+    failures.delete(key);
+}
+
+// Recovery code from this device's .env (ADMIN_RECOVERY_CODE). Compared in constant time.
+function recoveryCodeConfigured() {
+    return typeof process.env.ADMIN_RECOVERY_CODE === 'string' && process.env.ADMIN_RECOVERY_CODE.trim().length >= 12;
+}
+
+function recoveryCodeMatches(given) {
+    if (!recoveryCodeConfigured() || typeof given !== 'string') return false;
+    const norm = (s) => s.trim().toUpperCase().replace(/[\s-]/g, '');
+    const a = crypto.createHash('sha256').update(norm(process.env.ADMIN_RECOVERY_CODE)).digest();
+    const b = crypto.createHash('sha256').update(norm(given)).digest();
+    return crypto.timingSafeEqual(a, b);
+}
+
+// Browsers may call the API only from the app itself: the Vite dev page, or the installed app's
+// file:// page (sent as Origin "null"). Requests without an Origin (not from a web page) pass CORS;
+// they still need a session.
+const ALLOWED_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'null', 'file://']);
+const corsOptions = {
+    origin(origin, callback) {
+        callback(null, !origin || ALLOWED_ORIGINS.has(origin));
+    },
+};
+
+module.exports = {
+    createSession, endSession, endAllSessions, tokenOf, requireAuth,
+    lockedFor, recordFailure, clearFailures,
+    recoveryCodeConfigured, recoveryCodeMatches, corsOptions,
+};
--- a/server/index.js
+++ b/server/index.js
@@ -3,12 +3,17 @@ const cors = require('cors');
 const db = require('./db');
 const bcrypt = require('bcrypt');
 const { SALT_ROUNDS } = require('./constants');
+const { requireAuth, corsOptions } = require('./helpers/auth');
 
 const app = express();
 const PORT = process.env.PORT || 5000;
+// Only this device may connect. The app always calls its own server (localhost), so other
+// computers on the network have no reason to reach it. See docs/api-security/README.md.
+const HOST = process.env.HOST || '127.0.0.1';
 
-app.use(cors());
+app.use(cors(corsOptions)); // only the app's own page may call the API from a browser
 app.use(express.json());
+app.use(requireAuth);       // every API request needs a login session, except login/ping/reset
 
 // --- AUTO-MIGRATION: Hash plain text passwords on startup ---
 async function migratePasswords() {
@@ -43,6 +48,6 @@ app.use(require('./routes/system'));
 // Start accepting requests only after the schema migrations have run (they are quick and idempotent).
 require('./helpers/migrations').runMigrations(db)
     .catch((err) => console.error('[Migration] failed:', err.message))
-    .finally(() => app.listen(PORT, () => {
+    .finally(() => app.listen(PORT, HOST, () => {
     console.log(`Server running on port ${PORT}`);
 }));
--- a/server/routes/auth.js
+++ b/server/routes/auth.js
@@ -2,33 +2,63 @@ const express = require('express');
 const db = require('../db');
 const bcrypt = require('bcrypt');
 const { SALT_ROUNDS } = require('../constants');
+const auth = require('../helpers/auth');
 
 const router = express.Router();
 
 // 1. Authentication
 router.post('/api/login', async (req, res) => {
     const { username, password } = req.body;
+    // Attempt limit: after 5 wrong passwords for this username, wait 5 minutes (helpers/auth.js)
+    const lockKey = `login:${String(username || '').toLowerCase()}`;
+    const waitMin = auth.lockedFor(lockKey);
+    if (waitMin) {
+        return res.status(429).json({ success: false, message: `Too many failed attempts. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.` });
+    }
     try {
         // 1. Find user by username only (never compare plain text)
         const [users] = await db.execute('SELECT * FROM admin_users WHERE username = ?', [username]);
         if (users.length === 0) {
+            auth.recordFailure(lockKey);
             return res.status(401).json({ success: false, message: 'Invalid credentials.' });
         }
         // 2. Compare typed password against stored hash
         const isMatch = await bcrypt.compare(password, users[0].password);
         if (!isMatch) {
+            auth.recordFailure(lockKey);
             return res.status(401).json({ success: false, message: 'Invalid credentials.' });
         }
-        res.json({ success: true, user: { username: users[0].username } });
+        auth.clearFailures(lockKey);
+        // 3. Start a session. The token travels inside `user`, which the app already stores at login.
+        const token = auth.createSession(users[0].username);
+        res.json({ success: true, user: { username: users[0].username, token } });
     } catch (error) {
         console.error('Login Error:', error);
         res.status(500).json({ error: 'Internal server error' });
     }
 });
 
-// Reset Password (Forgot Password)
+// Log out: end this session (requires a session, checked by helpers/auth.js requireAuth)
+router.post('/api/logout', (req, res) => {
+    auth.endSession(auth.tokenOf(req));
+    res.json({ success: true });
+});
+
+// Reset Password (Forgot Password): needs this device's recovery code (ADMIN_RECOVERY_CODE in .env)
 router.put('/api/auth/reset-password', async (req, res) => {
-    const { username, newPassword } = req.body;
+    const { username, newPassword, recoveryCode } = req.body;
+    if (!auth.recoveryCodeConfigured()) {
+        return res.status(403).json({ error: 'Password reset is not set up on this device. Ask the system administrator to set ADMIN_RECOVERY_CODE in the .env file.' });
+    }
+    const waitMin = auth.lockedFor('reset');
+    if (waitMin) {
+        return res.status(429).json({ error: `Too many failed attempts. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.` });
+    }
+    if (!auth.recoveryCodeMatches(recoveryCode)) {
+        auth.recordFailure('reset');
+        return res.status(401).json({ error: 'The recovery code is incorrect.' });
+    }
+    auth.clearFailures('reset');
     try {
         const [users] = await db.execute('SELECT * FROM admin_users WHERE username = ?', [username]);
         if (users.length === 0) {
@@ -37,6 +67,7 @@ router.put('/api/auth/reset-password', async (req, res) => {
         // Hash the new password before saving
         const hashed = await bcrypt.hash(newPassword, SALT_ROUNDS);
         await db.execute('UPDATE admin_users SET password = ? WHERE username = ?', [hashed, username]);
+        auth.endAllSessions(); // anyone still logged in with the old password is logged out
         res.json({ success: true, message: 'Password updated successfully.' });
     } catch (error) {
         res.status(500).json({ error: error.message });
```

The login route keeps its two checks (user exists, bcrypt compare) and adds: the attempt limit before
them, and the session token in the success answer. The reset route keeps its user lookup and bcrypt hash
and adds: the recovery code check before them, and ending old sessions after.

## 3. Every changed line in the client

```diff
--- a/client/src/App.jsx
+++ b/client/src/App.jsx
@@ -11,6 +11,7 @@ import LedgerSummary from './pages/LedgerSummary';
 import Settings from './pages/Settings';
 
 import { NotificationProvider } from './context/NotificationContext';
+import api, { authHeader } from './utils/api';
 
 const App = () => {
   const [user, setUser] = React.useState(JSON.parse(localStorage.getItem('admin_user')));
@@ -21,6 +22,8 @@ const App = () => {
   };
 
   const handleLogout = () => {
+    // end the session on the server too (best effort); the token is read now, before it is removed
+    api.post('/logout', null, { headers: authHeader() }).catch(() => {});
     localStorage.removeItem('admin_user');
     setUser(null);
   };
--- a/client/src/pages/Login.jsx
+++ b/client/src/pages/Login.jsx
@@ -17,6 +17,7 @@ const Login = ({ onLogin }) => {
   // --- Forgot Password State ---
   const [showForgot, setShowForgot] = useState(false);
   const [fpUsername, setFpUsername] = useState('');
+  const [fpRecoveryCode, setFpRecoveryCode] = useState('');
   const [fpNewPassword, setFpNewPassword] = useState('');
   const [fpConfirmPassword, setFpConfirmPassword] = useState('');
   const [fpMessage, setFpMessage] = useState({ text: '', type: '' });
@@ -71,12 +72,14 @@ const Login = ({ onLogin }) => {
       const { data } = await api.put('/auth/reset-password', {
         username: fpUsername,
         newPassword: fpNewPassword,
+        recoveryCode: fpRecoveryCode,
       });
       if (data.success) {
         setFpMessage({ text: 'Password updated successfully! You can now log in.', type: 'success' });
         setTimeout(() => {
           setShowForgot(false);
           setFpUsername('');
+          setFpRecoveryCode('');
           setFpNewPassword('');
           setFpConfirmPassword('');
           setFpMessage({ text: '', type: '' });
@@ -268,7 +271,7 @@ const Login = ({ onLogin }) => {
                   </div>
                   <div>
                     <h2 className="font-bold" style={{ fontSize: '1.25rem' }}>Reset Password</h2>
-                    <p className="text-small text-muted">Enter your username and a new password.</p>
+                    <p className="text-small text-muted">Enter your username, this device's recovery code and a new password.</p>
                   </div>
                 </div>
               </div>
@@ -295,6 +298,19 @@ const Login = ({ onLogin }) => {
                   />
                 </div>
 
+                <div className="form-group mb-24">
+                  <label className="label">Recovery Code</label>
+                  <input
+                    type="password"
+                    className="input-field"
+                    value={fpRecoveryCode}
+                    onChange={(e) => setFpRecoveryCode(e.target.value)}
+                    placeholder="XXXX-XXXX-XXXX-XXXX"
+                    autoComplete="off"
+                    required
+                  />
+                </div>
+
                 <div className="form-group mb-24">
                   <label className="label">New Password</label>
                   <div style={inputWrap}>
--- a/client/src/pages/Settings.jsx
+++ b/client/src/pages/Settings.jsx
@@ -1,7 +1,7 @@
 import React, { useState, useEffect } from 'react';
 import { Database, Monitor, Download, Loader2, CheckCircle2, AlertTriangle, Server, RefreshCw } from 'lucide-react';
 import { useNotification } from '../context/NotificationContext';
-import api from '../utils/api';
+import api, { authHeader } from '../utils/api';
 import RolloverModal from '../components/modals/RolloverModal';
 
 const Settings = () => {
@@ -30,7 +30,7 @@ const Settings = () => {
   const handleBackup = async () => {
     setIsBackingUp(true);
     try {
-      const response = await fetch('http://localhost:5000/api/system/backup');
+      const response = await fetch('http://localhost:5000/api/system/backup', { headers: authHeader() });
 
       if (!response.ok) {
         // The server answers { error: '...' } on failure; show that reason when available.
--- a/client/src/utils/api.js
+++ b/client/src/utils/api.js
@@ -4,4 +4,37 @@ const api = axios.create({
   baseURL: 'http://localhost:5000/api',
 });
 
+// Login session (see docs/api-security/README.md). The server returns a token at login; it is kept
+// with the stored admin_user and sent with every request.
+export const authHeader = () => {
+  try {
+    const token = JSON.parse(localStorage.getItem('admin_user'))?.token;
+    return token ? { Authorization: `Bearer ${token}` } : {};
+  } catch {
+    return {};
+  }
+};
+
+api.interceptors.request.use((config) => {
+  Object.assign(config.headers, authHeader());
+  return config;
+});
+
+// Session ended (app restarted, 8 hours idle, password reset): go back to the login screen.
+// Wrong passwords on the login and reset forms also answer 401 and are left to those forms.
+let redirecting = false;
+api.interceptors.response.use(
+  (response) => response,
+  (error) => {
+    const url = error.config?.url || '';
+    if (error.response?.status === 401 && !['/login', '/logout', '/auth/reset-password'].includes(url) && !redirecting) {
+      redirecting = true;
+      localStorage.removeItem('admin_user');
+      window.location.hash = '#/login';
+      window.location.reload();
+    }
+    return Promise.reject(error);
+  }
+);
+
 export default api;
```

## 4. Behaviour proven by tests

See [TEST-REPORT.md](TEST-REPORT.md): security 51/51 on the real server entry and real database (rolled
back, identical afterwards), read answers identical before/after, rollover guards 42/42, Force Leave
behaviour unchanged.
