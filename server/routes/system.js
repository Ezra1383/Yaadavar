/*
 * Server status and test-server tools (Week 10).
 *   GET  /api/health                – for the test server's monitor / Docker health check (public)
 *   GET  /api/config                – environment label for the test banner and login page (public)
 *   POST /api/admin/reset-test-data – rebuild the mock clients between usability sessions (admin, never in production)
 */
const express = require('express');
const mongoose = require('mongoose');
const config = require('../config');
const { asyncRoute, HttpError, today } = require('../util');
const { requireAuth, requirePermission } = require('../auth');
const { audit } = require('../services/audit');

const publicRouter = express.Router();
const router = express.Router();

publicRouter.get('/health', (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ ok: dbUp, db: dbUp ? 'up' : 'down', version: config.version, env: config.appEnv, today: today() });
});

publicRouter.get('/config', (req, res) => {
  res.json({
    env: config.appEnv,
    version: config.version,
    // times on screen (last call, change log) are shown in the branch's time zone, like "today" and call-back times
    tz: config.tz,
    // the demo sign-in hint and the "mock data" banner are shown everywhere except production
    testData: config.appEnv !== 'production',
  });
});

router.post('/admin/reset-test-data', requireAuth, requirePermission('testdata.reset'), asyncRoute(async (req, res) => {
  if (config.appEnv === 'production') throw new HttpError(403, 'Test data can only be reset on a test or development server');
  const locale = req.body && req.body.locale === 'fa' ? 'fa' : 'en';
  // required lazily: seed pulls in the services, which is not needed for the public routes
  const { reset } = require('../seed'); // eslint-disable-line global-require
  await reset(locale);
  await audit(req, 'testdata.reset', { summary: `Test data rebuilt (${locale})`, details: { locale } });
  res.json({ ok: true, locale });
}));

module.exports = { publicRouter, router };
