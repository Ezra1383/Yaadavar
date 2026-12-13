const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const { requireAuth } = require('./auth');
const { HttpError } = require('./util');
const config = require('./config');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // Every request gets an id; errors show it so a problem report can be matched to the server log.
  app.use((req, res, next) => {
    req.id = crypto.randomUUID().slice(0, 8);
    res.set('X-Request-Id', req.id);
    next();
  });
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'same-origin');
    res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:");
    next();
  });

  // Mutating API calls must be JSON: together with SameSite=strict cookies this blocks cross-site form posts.
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
      return next(new HttpError(415, 'Send JSON'));
    }
    return next();
  });
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  const system = require('./routes/system');
  app.use('/api', system.publicRouter);
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api', system.router);
  app.use('/api', requireAuth);
  app.use('/api', require('./routes/admin'));
  app.use('/api', require('./routes/followups'));
  app.use('/api', require('./routes/overview'));
  app.use('/api/clients', require('./routes/clients'));
  app.use('/api/policies', require('./routes/policies'));
  app.use('/api/feedback', require('./routes/feedback'));
  app.use('/api/usability', require('./routes/usability'));
  app.use('/api', (req, res, next) => next(new HttpError(404, 'Not found')));

  app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, code: err.code, fields: err.details });
    }
    if (err instanceof mongoose.Error.ValidationError) {
      const fields = Object.fromEntries(Object.keys(err.errors).map((k) => [k, 'invalid']));
      return res.status(422).json({ error: 'Please check the highlighted fields', code: 'checkFields', fields });
    }
    if (err instanceof mongoose.Error.CastError) return res.status(404).json({ error: 'Not found', code: 'notFound' });
    if (err && err.code === 11000) {
      return res.status(409).json({ error: 'This record already exists', code: 'duplicate', fields: err.keyValue });
    }
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON', code: 'invalidJson' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Too much data in one request', code: 'tooLarge' });
    console.error(`[${req.id}] ${req.method} ${req.originalUrl}`, err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.', code: 'serverError', requestId: req.id });
  });

  return app;
}

module.exports = { createApp };
