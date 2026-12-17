'use strict';

/**
 * models/LearningResource.js
 * An external article, video or practice link for a skill. Links are only shown after they
 * have been verified (services/resourceResolver.js), so `verification_status` and
 * `verified_at` matter. Only https links are accepted.
 */

const mongoose = require('mongoose');
const { baseOptions } = require('./_shared');

const RESOURCE_TYPES = ['article', 'video', 'practice', 'interactive'];
const VERIFICATION_STATUS = ['unverified', 'verified', 'broken'];

const learningResourceSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2048,
      match: [/^https:\/\/[^\s]+$/i, 'url must be a valid https link'],
    },
    resource_type: { type: String, required: true, enum: RESOURCE_TYPES },
    provider: { type: String, default: '', trim: true, maxlength: 100 },
    summary: { type: String, default: '', trim: true, maxlength: 500 },
    language: { type: String, default: 'en', trim: true, lowercase: true },
    duration_minutes: { type: Number, default: null, min: 0 },

    skill_key: { type: String, required: true, trim: true, lowercase: true },
    topic_key: { type: String, required: true, trim: true, lowercase: true },
    level: { type: String, default: null, trim: true }, // standard band this suits, e.g. lower_secondary

    verification_status: { type: String, enum: VERIFICATION_STATUS, default: 'unverified' },
    verified_at: { type: Date, default: null },
    last_http_status: { type: Number, default: null },
    active: { type: Boolean, default: true },
  },
  baseOptions()
);

learningResourceSchema.index({ skill_key: 1, active: 1, verification_status: 1 });
learningResourceSchema.index({ url: 1, skill_key: 1 }, { unique: true });

learningResourceSchema.statics.RESOURCE_TYPES = RESOURCE_TYPES;
learningResourceSchema.statics.VERIFICATION_STATUS = VERIFICATION_STATUS;

module.exports = mongoose.models.LearningResource || mongoose.model('LearningResource', learningResourceSchema);
