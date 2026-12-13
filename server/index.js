const config = require('./config');
const db = require('./db');
const { createApp } = require('./app');
const reminders = require('./services/reminders');
const { seedIfEmpty } = require('./seed');

async function main() {
  await db.connect();
  await reminders.ensureDefaultRules();
  if (config.seedDemo && config.appEnv !== 'development' && !process.env.DEMO_PASSWORD) {
    console.warn('Warning: DEMO_PASSWORD is not set, so new demo accounts get the public default password. Set it in .env.');
  }
  if (config.seedDemo) await seedIfEmpty();
  await reminders.startScheduler(); // first sync now, then hourly
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Yaadavar running on http://localhost:${config.port}`);
  });
  const stop = async () => {
    server.close();
    await db.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
