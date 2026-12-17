'use strict';

/**
 * config/env.js
 * Loads .env, validates every variable with Zod and exports ONE frozen config object.
 * If anything required is missing or invalid, the app refuses to start (exit code 1).
 * Secrets are redacted if the object is ever logged or JSON-serialised.
 */

const path = require('path');
const util = require('util');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env'), quiet: true });
const { z } = require('zod');

const PLACEHOLDER_SECRETS = ['change-me-to-a-long-random-string', 'changeme', 'secret'];

// Treat blank values (e.g. "LLM_API_KEY=") the same as "not set".
const raw = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === 'string' && value.trim() !== '') raw[key] = value.trim();
}

// Tests should run without a hand-written .env file.
if (raw.NODE_ENV === 'test') {
  raw.MONGO_URI = raw.MONGO_URI || 'mongodb://127.0.0.1:27017/learntrace_test';
  raw.SESSION_SECRET = raw.SESSION_SECRET || 'test-only-session-secret-0123456789abcdef';
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),

    MONGO_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),

    SESSION_SECRET: z.string().min(16, 'must be at least 16 characters'),
    SESSION_TTL_HOURS: z.coerce.number().positive().max(24 * 30).default(24),

    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),

    LLM_PROVIDER: z.enum(['anthropic', 'openai', 'none']).default('anthropic'),
    LLM_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().optional(),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.NODE_ENV !== 'production') return;
    const fail = (key, message) =>
      ctx.addIssue({ code: 'custom', path: [key], message });

    if (cfg.SESSION_SECRET.length < 32) fail('SESSION_SECRET', 'must be at least 32 characters in production');
    if (PLACEHOLDER_SECRETS.includes(cfg.SESSION_SECRET)) fail('SESSION_SECRET', 'must not be a placeholder value in production');
    if (cfg.CORS_ORIGINS.split(',').some((o) => o.trim() === '*')) fail('CORS_ORIGINS', 'must list explicit origins in production (no "*")');
  });

const parsed = schema.safeParse(raw);

if (!parsed.success) {
  const lines = parsed.error.issues.map((issue) => {
    const name = issue.path.join('.') || 'env';
    const missing = issue.path.length > 0 && raw[issue.path[0]] === undefined;
    return `  - ${name}: ${missing ? 'is required but not set' : issue.message}`;
  });
  const message = `Invalid environment configuration:\n${lines.join('\n')}\nSee .env.example for the expected variables.`;
  if (raw.NODE_ENV === 'test') throw new Error(message);
  console.error(message);
  process.exit(1);
}

const v = parsed.data;

const env = {
  nodeEnv: v.NODE_ENV,
  isProduction: v.NODE_ENV === 'production',
  isDevelopment: v.NODE_ENV === 'development',
  isTest: v.NODE_ENV === 'test',

  port: v.PORT,
  mongoUri: v.MONGO_URI,

  sessionSecret: v.SESSION_SECRET,
  sessionTtlHours: v.SESSION_TTL_HOURS,
  sessionTtlMs: v.SESSION_TTL_HOURS * 60 * 60 * 1000,

  corsOrigins: v.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  trustProxy: v.TRUST_PROXY,
  logLevel: v.LOG_LEVEL,

  llmProvider: v.LLM_PROVIDER,
  llmApiKey: v.LLM_API_KEY || null,
  llmModel: v.LLM_MODEL || null,
  llmTimeoutMs: v.LLM_TIMEOUT_MS,
};

// Never leak secrets through console.log(env) or JSON.stringify(env).
const redacted = () => ({
  ...env,
  mongoUri: '[redacted]',
  sessionSecret: '[redacted]',
  llmApiKey: env.llmApiKey ? '[redacted]' : null,
});
Object.defineProperty(env, 'toJSON', { value: redacted, enumerable: false });
Object.defineProperty(env, util.inspect.custom, { value: redacted, enumerable: false });

module.exports = Object.freeze(env);
