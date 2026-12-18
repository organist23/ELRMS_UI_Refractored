// API security: login sessions, the auth check for every API request, login/reset attempt limits
// and the recovery code check. See docs/api-security/README.md.
//
// Sessions live in this server's memory only (no database table): restarting the server (closing
// the app) ends every session, so the admin logs in again when the app starts.
const crypto = require('crypto');

const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;   // a session ends after 8 hours without any request
const MAX_FAILED = 5;                          // wrong attempts allowed ...
const LOCK_MS = 5 * 60 * 1000;                 // ... before a 5-minute pause

const sessions = new Map();   // token -> { username, lastSeen }
const failures = new Map();   // key -> { count, lockedUntil }

// Requests that work without a session: logging in, the database check on the login screen, and
// the password reset (which is protected by the recovery code instead).
// HEAD /api/ping is the GET ping without a body; startup tools (wait-on in electron:dev) use it.
const PUBLIC = new Set(['POST /api/login', 'GET /api/ping', 'HEAD /api/ping', 'PUT /api/auth/reset-password']);

function createSession(username) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { username, lastSeen: Date.now() });
    return token;
}

function endSession(token) {
    sessions.delete(token);
}

function endAllSessions() {
    sessions.clear();
}

function tokenOf(req) {
    const header = req.get('authorization') || '';
    const match = header.match(/^Bearer ([a-f0-9]{64})$/i);
    return match ? match[1] : null;
}

// Express middleware, mounted before all routes in index.js.
function requireAuth(req, res, next) {
    if (req.method === 'OPTIONS') return next();             // CORS preflight
    if (PUBLIC.has(`${req.method} ${req.path}`)) return next();
    const token = tokenOf(req);
    const session = token && sessions.get(token);
    if (!session || Date.now() - session.lastSeen > SESSION_IDLE_MS) {
        if (token) sessions.delete(token);
        return res.status(401).json({ error: 'Your session has ended. Please log in again.' });
    }
    session.lastSeen = Date.now();
    req.adminUser = session.username;
    next();
}

// Attempt limit (login and password reset). `key` is e.g. "login:admin".
function lockedFor(key) {
    const f = failures.get(key);
    if (!f || !f.lockedUntil) return 0;
    const left = f.lockedUntil - Date.now();
    if (left <= 0) { failures.delete(key); return 0; }
    return Math.ceil(left / 60000);
}

function recordFailure(key) {
    const f = failures.get(key) || { count: 0, lockedUntil: 0 };
    f.count += 1;
    if (f.count >= MAX_FAILED) { f.lockedUntil = Date.now() + LOCK_MS; f.count = 0; }
    failures.set(key, f);
}

function clearFailures(key) {
    failures.delete(key);
}

// Recovery code from this device's .env (ADMIN_RECOVERY_CODE). Compared in constant time.
function recoveryCodeConfigured() {
    return typeof process.env.ADMIN_RECOVERY_CODE === 'string' && process.env.ADMIN_RECOVERY_CODE.trim().length >= 12;
}

function recoveryCodeMatches(given) {
    if (!recoveryCodeConfigured() || typeof given !== 'string') return false;
    const norm = (s) => s.trim().toUpperCase().replace(/[\s-]/g, '');
    const a = crypto.createHash('sha256').update(norm(process.env.ADMIN_RECOVERY_CODE)).digest();
    const b = crypto.createHash('sha256').update(norm(given)).digest();
    return crypto.timingSafeEqual(a, b);
}

// Browsers may call the API only from the app itself: the Vite dev page, or the installed app's
// file:// page (sent as Origin "null"). Requests without an Origin (not from a web page) pass CORS;
// they still need a session.
const ALLOWED_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'null', 'file://']);
const corsOptions = {
    origin(origin, callback) {
        callback(null, !origin || ALLOWED_ORIGINS.has(origin));
    },
};

module.exports = {
    createSession, endSession, endAllSessions, tokenOf, requireAuth,
    lockedFor, recordFailure, clearFailures,
    recoveryCodeConfigured, recoveryCodeMatches, corsOptions,
};
