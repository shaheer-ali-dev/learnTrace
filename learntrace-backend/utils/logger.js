'use strict';

/**
 * utils/logger.js
 * Small leveled logger with no extra dependencies.
 *  - development: readable single lines;  production: one JSON object per line.
 *  - tests: silent by default.
 *  - Secrets are scrubbed before anything is written: sensitive keys (password, token,
 *    authorization, api_key, answer_key, ...), database credentials, JWTs, "Bearer ..." headers
 *    and the app's own SESSION_SECRET / LLM_API_KEY values wherever they appear.
 *  - Error objects are serialised safely (including `cause`), and circular or huge values
 *    cannot break or flood the log.
 *
 *     logger.info('assessment started', { assessmentId });
 *     logger.error('generation failed', err);
 *     const log = logger.child({ requestId });   // adds requestId to every line
 */

const env = require('../config/env');

const LEVELS = Object.freeze({ silent: -1, error: 0, warn: 1, info: 2, debug: 3 });
const RESERVED_KEYS = new Set(['time', 'level', 'msg']);

const SENSITIVE_KEY =
  /(secret|password|passwd|token|authorization|cookie|api[_-]?key|mongo[_-]?uri|connection[_-]?string|answer[_-]?key|anonymous[_-]?id)/i;

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_LENGTH = 2000;
const MAX_STACK_LINES = 12;

// Literal secrets from the environment (ignored if too short to be meaningful).
const LITERAL_SECRETS = [env.sessionSecret, env.llmApiKey].filter((s) => typeof s === 'string' && s.length >= 8);

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function scrubString(input) {
  let out = input;
  for (const secret of LITERAL_SECRETS) out = out.replace(new RegExp(escapeRegExp(secret), 'g'), '[redacted]');
  out = out.replace(/(mongodb(?:\+srv)?:\/\/)([^@/\s]+)@/gi, '$1***@');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]');
  out = out.replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, '[redacted-jwt]');
  out = out.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted-key]');
  if (out.length > MAX_STRING_LENGTH) out = `${out.slice(0, MAX_STRING_LENGTH)}…[truncated]`;
  return out;
}

function serialiseError(err, depth, seen) {
  const out = { name: err.name, message: scrubString(String(err.message || '')) };
  if (err.code !== undefined) out.code = err.code;
  if (err.statusCode !== undefined) out.statusCode = err.statusCode;
  if (err.stack) out.stack = scrubString(String(err.stack).split('\n').slice(0, MAX_STACK_LINES).join('\n'));
  if (err.cause !== undefined && depth < MAX_DEPTH) out.cause = sanitise(err.cause, depth + 1, seen);
  return out;
}

/** Deep copy that is safe to print: redacted, bounded, and free of circular references. */
function sanitise(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;

  switch (typeof value) {
    case 'string':
      return scrubString(value);
    case 'number':
    case 'boolean':
      return value;
    case 'bigint':
      return value.toString();
    case 'function':
      return '[function]';
    case 'symbol':
      return value.toString();
    default:
      break;
  }

  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (depth >= MAX_DEPTH) return '[max depth]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (value instanceof Error) return serialiseError(value, depth, seen);
  if (Buffer.isBuffer(value)) return `[buffer ${value.length} bytes]`;
  if (value instanceof Map) return sanitise(Object.fromEntries(value), depth + 1, seen);
  if (value instanceof Set) return sanitise([...value], depth + 1, seen);

  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitise(item, depth + 1, seen));
    if (value.length > MAX_ARRAY_ITEMS) items.push(`…${value.length - MAX_ARRAY_ITEMS} more`);
    return items;
  }

  // Objects that know how to serialise themselves (Mongoose documents, ObjectId, the env config).
  if (typeof value.toJSON === 'function') {
    try {
      return sanitise(value.toJSON(), depth + 1, seen);
    } catch (e) {
      return '[unserialisable]';
    }
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : sanitise(val, depth + 1, seen);
  }
  return out;
}

const COLORS = { error: '\x1b[31m', warn: '\x1b[33m', info: '\x1b[36m', debug: '\x1b[90m' };
const RESET = '\x1b[0m';

function defaultWrite(level, line) {
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

/**
 * @param {object} [options]
 * @param {string} [options.level]    silent | error | warn | info | debug
 * @param {string} [options.format]   'json' or 'pretty'
 * @param {Function} [options.write]  (level, line) => void   (handy for tests)
 * @param {object} [options.context]  fields added to every line
 */
function createLogger({ level, format, write = defaultWrite, context = {} } = {}) {
  let threshold = LEVELS[level] !== undefined ? LEVELS[level] : LEVELS.info;
  const outputFormat = format || 'pretty';
  const useColor = outputFormat === 'pretty' && Boolean(process.stdout && process.stdout.isTTY);

  const isLevelEnabled = (lvl) => LEVELS[lvl] !== undefined && LEVELS[lvl] <= threshold && LEVELS[lvl] >= 0;

  function emit(lvl, message, meta) {
    if (!isLevelEnabled(lvl)) return;

    // Accept log.error(err), log.error('text', err) and log.error('text', { ...fields }).
    let msg = message;
    let fields = meta;
    if (message instanceof Error) {
      fields = { err: message };
      msg = message.message;
    } else if (meta instanceof Error) {
      fields = { err: meta };
    }
    msg = scrubString(String(msg));

    const safe = sanitise({ ...context, ...(fields && typeof fields === 'object' ? fields : { value: fields }) });
    const time = new Date().toISOString();

    let line;
    if (outputFormat === 'json') {
      const record = { time, level: lvl, msg };
      for (const [k, v] of Object.entries(safe)) if (!RESERVED_KEYS.has(k)) record[k] = v;
      line = JSON.stringify(record);
    } else {
      const label = lvl.toUpperCase().padEnd(5);
      const head = useColor ? `${COLORS[lvl]}${label}${RESET}` : label;
      const rest = Object.keys(safe).length ? ` ${JSON.stringify(safe)}` : '';
      line = `${time} ${head} ${msg}${rest}`;
    }
    write(lvl, line);
  }

  const api = {
    error: (message, meta) => emit('error', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    info: (message, meta) => emit('info', message, meta),
    debug: (message, meta) => emit('debug', message, meta),
    child: (extra = {}) => createLogger({ level: getLevelName(), format: outputFormat, write, context: { ...context, ...extra } }),
    setLevel(newLevel) {
      if (LEVELS[newLevel] === undefined) throw new Error(`Unknown log level: ${newLevel}`);
      threshold = LEVELS[newLevel];
    },
    getLevel: () => getLevelName(),
    isLevelEnabled,
  };

  function getLevelName() {
    return Object.keys(LEVELS).find((name) => LEVELS[name] === threshold);
  }

  return api;
}

// Tests stay quiet unless a test creates its own logger.
const defaultLevel = env.isTest ? 'silent' : env.logLevel;
const logger = createLogger({ level: defaultLevel, format: env.isProduction ? 'json' : 'pretty' });

module.exports = logger;
module.exports.createLogger = createLogger;
module.exports.sanitise = sanitise;
module.exports.LEVELS = LEVELS;
