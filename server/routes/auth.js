const express = require('express');
const db = require('../db');
const bcrypt = require('bcrypt');
const { SALT_ROUNDS } = require('../constants');
const auth = require('../helpers/auth');

const router = express.Router();

// 1. Authentication
router.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    // Attempt limit: after 5 wrong passwords for this username, wait 5 minutes (helpers/auth.js)
    const lockKey = `login:${String(username || '').toLowerCase()}`;
    const waitMin = auth.lockedFor(lockKey);
    if (waitMin) {
        return res.status(429).json({ success: false, message: `Too many failed attempts. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.` });
    }
    try {
        // 1. Find user by username only (never compare plain text)
        const [users] = await db.execute('SELECT * FROM admin_users WHERE username = ?', [username]);
        if (users.length === 0) {
            auth.recordFailure(lockKey);
            return res.status(401).json({ success: false, message: 'Invalid credentials.' });
        }
        // 2. Compare typed password against stored hash
        const isMatch = await bcrypt.compare(password, users[0].password);
        if (!isMatch) {
            auth.recordFailure(lockKey);
            return res.status(401).json({ success: false, message: 'Invalid credentials.' });
        }
        auth.clearFailures(lockKey);
        // 3. Start a session. The token travels inside `user`, which the app already stores at login.
        const token = auth.createSession(users[0].username);
        res.json({ success: true, user: { username: users[0].username, token } });
    } catch (error) {
        console.error('Login Error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Log out: end this session (requires a session, checked by helpers/auth.js requireAuth)
router.post('/api/logout', (req, res) => {
    auth.endSession(auth.tokenOf(req));
    res.json({ success: true });
});

// Reset Password (Forgot Password): needs this device's recovery code (ADMIN_RECOVERY_CODE in .env)
router.put('/api/auth/reset-password', async (req, res) => {
    const { username, newPassword, recoveryCode } = req.body;
    if (!auth.recoveryCodeConfigured()) {
        return res.status(403).json({ error: 'Password reset is not set up on this device. Ask the system administrator to set ADMIN_RECOVERY_CODE in the .env file.' });
    }
    const waitMin = auth.lockedFor('reset');
    if (waitMin) {
        return res.status(429).json({ error: `Too many failed attempts. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.` });
    }
    if (!auth.recoveryCodeMatches(recoveryCode)) {
        auth.recordFailure('reset');
        return res.status(401).json({ error: 'The recovery code is incorrect.' });
    }
    auth.clearFailures('reset');
    try {
        const [users] = await db.execute('SELECT * FROM admin_users WHERE username = ?', [username]);
        if (users.length === 0) {
            return res.status(404).json({ error: 'Username not found.' });
        }
        // Hash the new password before saving
        const hashed = await bcrypt.hash(newPassword, SALT_ROUNDS);
        await db.execute('UPDATE admin_users SET password = ? WHERE username = ?', [hashed, username]);
        auth.endAllSessions(); // anyone still logged in with the old password is logged out
        res.json({ success: true, message: 'Password updated successfully.' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
