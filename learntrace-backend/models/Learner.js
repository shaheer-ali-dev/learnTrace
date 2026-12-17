'use strict';

/**
 * models/Learner.js
 * An anonymous learner. There are no accounts in the MVP: the learner is identified by a
 * random `anonymous_id` that goes into the signed session token (middleware/anonymousSession.js).
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const { INPUT_LIMITS } = require('../config/assessment');
const { baseOptions } = require('./_shared');

// Remove control characters and angle brackets from free-text names.
const cleanName = (value) => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
  return cleaned || null;
};

const learnerSchema = new mongoose.Schema(
  {
    anonymous_id: {
      type: String,
      default: () => crypto.randomUUID(),
      required: true,
      unique: true,
      immutable: true,
    },
    display_name: {
      type: String,
      default: null,
      trim: true,
      set: cleanName,
      maxlength: INPUT_LIMITS.displayNameMaxLength,
    },
    declared_standard: { type: String, default: null, trim: true },
    last_seen_at: { type: Date, default: Date.now },
  },
  // The anonymous id is a credential-like value, so it is never sent back in JSON.
  baseOptions((doc, ret) => {
    delete ret.anonymous_id;
    return ret;
  })
);

module.exports = mongoose.models.Learner || mongoose.model('Learner', learnerSchema);
