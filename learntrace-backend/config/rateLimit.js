'use strict';

/**
 * config/rateLimit.js
 * Option objects for express-rate-limit (v7). middleware/rateLimiter.js turns each
 * entry into a limiter. Endpoints that can trigger LLM work get the strictest limits.
 * Rate limiting is skipped in the test environment.
 */

const env = require('./env');

const MINUTE = 60 * 1000;

const make = ({ windowMs, limit, message }) => ({
  windowMs,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: { error: { code: 'RATE_LIMITED', message } },
});

module.exports = Object.freeze({
  // Applied to every route.
  global: make({
    windowMs: 15 * MINUTE,
    limit: 300,
    message: 'Too many requests. Please wait a few minutes and try again.',
  }),

  // POST /api/assessments
  createAssessment: make({
    windowMs: 15 * MINUTE,
    limit: 20,
    message: 'Too many assessments started. Please wait before starting another.',
  }),

  // POST /api/assessments/:id/responses (an answer can trigger question generation)
  submitResponse: make({
    windowMs: 15 * MINUTE,
    limit: 120,
    message: 'You are answering too quickly. Please slow down and try again.',
  }),

  // GET results and learning modules
  readResults: make({
    windowMs: 15 * MINUTE,
    limit: 200,
    message: 'Too many requests for results. Please try again shortly.',
  }),

  // POST /api/assessments/:id/reassess
  reassess: make({
    windowMs: 15 * MINUTE,
    limit: 10,
    message: 'Too many reassessments requested. Please try again later.',
  }),

  // Any route path that calls the LLM generator (extra guard on top of the above).
  generation: make({
    windowMs: 60 * MINUTE,
    limit: 30,
    message: 'Question generation limit reached. Please try again later.',
  }),
});
