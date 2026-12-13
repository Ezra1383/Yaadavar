const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const config = require('./config');

// Keep the downloaded mongod binary inside the project, whatever folder the app is started from.
process.env.MONGOMS_DOWNLOAD_DIR = process.env.MONGOMS_DOWNLOAD_DIR
  || path.join(__dirname, '..', 'node_modules', '.cache', 'mongodb-memory-server');

let memoryServer = null;

/**
 * Connect to MongoDB. With MONGODB_URI set, that server is used.
 * Without it, a local mongod is started through mongodb-memory-server with its data kept in
 * ./data/db, so the app runs on a laptop with nothing else installed.
 * Pass { ephemeral: true } (tests) for a throwaway in-memory database.
 */
async function connect({ uri = config.mongoUri, ephemeral = false } = {}) {
  if (!uri) {
    let MongoMemoryServer;
    try {
      ({ MongoMemoryServer } = require('mongodb-memory-server'));
    } catch (e) {
      throw new Error('MONGODB_URI is not set and mongodb-memory-server is not installed. ' +
        'Set MONGODB_URI in .env to your MongoDB server.');
    }
    const opts = {};
    if (!ephemeral) {
      const dbPath = path.join(__dirname, '..', 'data', 'db');
      fs.mkdirSync(dbPath, { recursive: true });
      opts.instance = { dbPath, storageEngine: 'wiredTiger', port: 27027 };
    }
    memoryServer = await MongoMemoryServer.create(opts);
    uri = memoryServer.getUri('yaadavar');
    if (!ephemeral) console.log(`Local MongoDB started (${uri}), data in ./data/db`);
  }
  await mongoose.connect(uri);
  return mongoose.connection;
}

async function disconnect() {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  memoryServer = null;
}

module.exports = { connect, disconnect };
