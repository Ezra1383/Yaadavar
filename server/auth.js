const jwt = require('jsonwebtoken');
const config = require('./config');
const { User } = require('./models');
const { HttpError } = require('./util');
const { RANK, can, isManager } = require('./permissions');

const COOKIE = 'yaadavar_token';
const TOKEN_HOURS = 12;

function issueToken(res, user) {
  const token = jwt.sign({ sub: String(user._id), role: user.role }, config.jwtSecret, { expiresIn: `${TOKEN_HOURS}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    maxAge: TOKEN_HOURS * 3600 * 1000,
  });
}

function clearToken(res) { res.clearCookie(COOKIE); }

/**
 * Loads req.user from the session cookie; 401 if missing, expired, the account was deactivated,
 * or the password was changed after the token was issued (signs out other devices).
 */
async function requireAuth(req, res, next) {
  try {
    const token = req.cookies[COOKIE];
    if (!token) throw new HttpError(401, 'Not signed in');
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch (e) {
      throw new HttpError(401, 'Session expired');
    }
    const user = await User.findById(payload.sub);
    if (!user || !user.active) throw new HttpError(401, 'Account is not active');
    if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      throw new HttpError(401, 'Session expired');
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** requireRole('manager') lets managers and admins through. */
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || RANK[req.user.role] < RANK[role]) return next(new HttpError(403, 'You do not have permission for this'));
    return next();
  };
}

/** requirePermission('overview.view') – see permissions.js. */
function requirePermission(perm) {
  return (req, res, next) => (can(req.user, perm) ? next() : next(new HttpError(403, 'You do not have permission for this')));
}

/* Simple login throttle: 5 failed attempts per username+IP per 15 minutes. */
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
function throttleKey(req, username) { return `${req.ip}|${String(username).toLowerCase()}`; }
function checkThrottle(req, username) {
  const entry = failures.get(throttleKey(req, username));
  if (entry && entry.count >= 5 && Date.now() - entry.first < WINDOW_MS) {
    throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  }
}
function recordFailure(req, username) {
  const k = throttleKey(req, username);
  const entry = failures.get(k);
  if (!entry || Date.now() - entry.first >= WINDOW_MS) failures.set(k, { count: 1, first: Date.now() });
  else entry.count += 1;
}
function clearFailures(req, username) { failures.delete(throttleKey(req, username)); }

module.exports = {
  issueToken, clearToken, requireAuth, requireRole, requirePermission, isManager, checkThrottle, recordFailure, clearFailures,
};
