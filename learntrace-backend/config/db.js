'use strict';

/**
 * config/db.js
 * MongoDB connection via Mongoose: retry on startup, connection event logging,
 * graceful disconnect and a status helper for the /health route.
 */

const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

mongoose.set('strictQuery', true);

const CONNECTION_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: 8000, // give up on an unreachable server after 8s per attempt
  socketTimeoutMS: 45000,
  maxPoolSize: 10,
  autoIndex: true, // needed so unique indexes on `key` fields get created
});

const READY_STATES = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Hide credentials if the URI ever ends up in a log line.
const redactUri = (uri) => uri.replace(/\/\/([^@/]+)@/, '//***@');

let listenersAttached = false;

function attachListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  const { connection } = mongoose;
  connection.on('connected', () => logger.info('[db] connected'));
  connection.on('disconnected', () => logger.warn('[db] disconnected'));
  connection.on('reconnected', () => logger.info('[db] reconnected'));
  connection.on('error', (err) => logger.error('[db] connection error', err));
}

/**
 * Connects to MongoDB, retrying with a growing delay.
 * Throws the last error if every attempt fails (the caller decides whether to exit).
 */
async function connectDB({ retries = 3, delayMs = 2000 } = {}) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;

  attachListeners();
  let lastError;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await mongoose.connect(env.mongoUri, CONNECTION_OPTIONS);
      logger.info(`[db] ready: ${redactUri(env.mongoUri)}`);
      return mongoose.connection;
    } catch (err) {
      lastError = err;
      logger.error(`[db] attempt ${attempt}/${retries} failed`, err);
      if (attempt < retries) await sleep(delayMs * attempt);
    }
  }
  throw lastError;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('[db] connection closed');
  }
}

const isDbConnected = () => mongoose.connection.readyState === 1;
const getDbStatus = () => READY_STATES[mongoose.connection.readyState] || 'unknown';

module.exports = { connectDB, disconnectDB, isDbConnected, getDbStatus };
