'use strict';

/**
 * config/llm.js
 * Settings for the swappable LLM adapter (services/llmAdapter.js).
 * The LLM is OPTIONAL: with no API key `enabled` is false and the app runs on the
 * validated question bank only. The API key is exposed through getApiKey() only,
 * so printing this config never leaks it.
 */

const env = require('./env');

const SUPPORTED_PROVIDERS = Object.freeze(['anthropic', 'openai', 'none']);

const DEFAULT_MODELS = Object.freeze({
  anthropic: 'claude-sonnet-5-5',
  openai: 'gpt-4o-mini',
  none: null,
});

const provider = env.llmProvider;
const enabled = provider !== 'none' && Boolean(env.llmApiKey);

const llm = {
  supportedProviders: SUPPORTED_PROVIDERS,
  provider,
  model: env.llmModel || DEFAULT_MODELS[provider],
  enabled,

  timeoutMs: env.llmTimeoutMs,
  maxRetries: 2,
  retryBaseDelayMs: 800, // grows per retry: 800ms, 1600ms, ...

  // Turn individual LLM-backed features on/off without touching code.
  features: {
    questionGeneration: true, // create a candidate question only when the bank has none
    workingEvaluation: true, // score written working against the rubric
    learningContent: true, // explanations and targeted practice for gaps
  },

  generation: {
    temperature: 0.5,
    maxOutputTokens: 1500,
    maxPerAssessment: 2, // hard cap per session
    maxPerSkillPerAssessment: 1,
    maxRegenerationAttempts: 2, // retries when a candidate fails validation
    dailyGlobalCap: 300, // total generated questions per 24h (counted from the DB)
  },

  evaluation: {
    temperature: 0, // deterministic scoring
    maxOutputTokens: 600,
    maxWorkingTextChars: 2000,
  },

  learning: {
    temperature: 0.4,
    maxOutputTokens: 1200,
  },

  getApiKey: () => env.llmApiKey,

  /** Whether a given feature can actually run right now. */
  isFeatureEnabled(feature) {
    return enabled && Boolean(llm.features[feature]);
  },

  /** Safe summary for logs and health output (no secrets). */
  describe() {
    return { provider, model: llm.model, enabled, features: llm.features };
  },
};

module.exports = llm;
