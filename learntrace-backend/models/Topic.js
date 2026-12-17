'use strict';

/**
 * models/Topic.js
 * A (topic, subtopic) pair in the catalog, loaded from data/topics.json.
 * Catalog entities reference each other by stable string `key` (not ObjectId),
 * which keeps the seed data readable and the seed script idempotent.
 */

const mongoose = require('mongoose');
const { SUBJECT } = require('../config/assessment');
const { baseOptions } = require('./_shared');

const KEY_PATTERN = /^[a-z0-9][a-z0-9_.]*$/;

const topicSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true, lowercase: true, match: KEY_PATTERN },
    subject: { type: String, required: true, trim: true, default: SUBJECT, index: true },
    topic_name: { type: String, required: true, trim: true, maxlength: 100 },
    subtopic_name: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    prerequisite_keys: { type: [String], default: [] },
    supported_standards: { type: [String], default: [] },
    supported: { type: Boolean, default: true, index: true },
    order: { type: Number, default: 0 },
  },
  baseOptions()
);

topicSchema.index({ subject: 1, supported: 1, order: 1 });

module.exports = mongoose.models.Topic || mongoose.model('Topic', topicSchema);
