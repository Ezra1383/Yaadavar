const express = require('express');
const bcrypt = require('bcryptjs');
const { User } = require('../models');
const { asyncRoute, HttpError, clean } = require('../util');
const auth = require('../auth');
const { permissionsFor } = require('../permissions');

const publicUser = (user) => ({ ...user.toPublic(), permissions: permissionsFor(user) });

const router = express.Router();

router.post('/login', asyncRoute(async (req, res) => {
  const username = clean(req.body.username || '').toLowerCase();
  const password = String(req.body.password || '');
  if (!username || !password) throw new HttpError(400, 'Enter your username and password');
  auth.checkThrottle(req, username);
  const user = await User.findOne({ username });
  const ok = user && user.active && await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    auth.recordFailure(req, username);
    throw new HttpError(401, 'Wrong username or password');
  }
  auth.clearFailures(req, username);
  auth.issueToken(res, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', (req, res) => {
  auth.clearToken(res);
  res.json({ ok: true });
});

router.get('/me', auth.requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.patch('/me', auth.requireAuth, asyncRoute(async (req, res) => {
  if (req.body.lang) {
    if (!['en', 'fa'].includes(req.body.lang)) throw new HttpError(400, 'Unknown language');
    req.user.lang = req.body.lang;
  }
  if (req.body.newPassword) {
    if (!await bcrypt.compare(String(req.body.currentPassword || ''), req.user.passwordHash)) {
      throw new HttpError(400, 'Current password is wrong');
    }
    if (String(req.body.newPassword).length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    req.user.passwordHash = await bcrypt.hash(String(req.body.newPassword), 10);
    req.user.passwordChangedAt = new Date();
    auth.issueToken(res, req.user); // keep this device signed in, sign out the others
  }
  if (req.body.alertPrefs && typeof req.body.alertPrefs === 'object') {
    ['sound', 'desktop'].forEach((k) => {
      if (req.body.alertPrefs[k] !== undefined) req.user.set(`alertPrefs.${k}`, Boolean(req.body.alertPrefs[k]));
    });
  }
  await req.user.save();
  res.json({ user: publicUser(req.user) });
}));

module.exports = router;
