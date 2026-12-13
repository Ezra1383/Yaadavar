const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pkg = require('../package.json');

// development: your own machine; test: the shared test server (mock data, banner shown); production: real use.
const appEnv = ['development', 'test', 'production'].includes(process.env.APP_ENV) ? process.env.APP_ENV : 'development';
const DEFAULT_SECRET = 'yaadavar-dev-secret';
const jwtSecret = process.env.JWT_SECRET || DEFAULT_SECRET;

if (appEnv !== 'development' && (jwtSecret === DEFAULT_SECRET || jwtSecret === 'change-me-in-production' || jwtSecret.length < 24)) {
  throw new Error('Set JWT_SECRET to a long random value (24+ characters) in .env before running a test or production server.');
}

module.exports = {
  appEnv,
  version: pkg.version,
  port: Number(process.env.PORT) || 3000,
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret,
  // Send the login cookie over HTTPS only. Defaults to on in production; set COOKIE_SECURE=false for a plain-HTTP test server.
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : appEnv === 'production',
  tz: process.env.APP_TZ || 'Asia/Tehran',
  // Which proxies may set X-Forwarded-For (for the sign-in limit per address). 'loopback' when the proxy runs on the
  // same machine; 'uniquelocal' when it is another container on a private network (docker-compose.yml).
  trustProxy: process.env.TRUST_PROXY || 'loopback',
  seedDemo: (process.env.SEED_DEMO || (appEnv === 'production' ? 'false' : 'true')) !== 'false',
  // Language of the made-up demo clients: en or fa.
  seedLocale: process.env.SEED_LOCALE === 'fa' ? 'fa' : 'en',
  // How far ahead rule-based follow-ups are created. A daily sweep extends the window.
  horizonDays: 400,
};
