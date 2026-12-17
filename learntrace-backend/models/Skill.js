'use strict';

/**
 * models/Skill.js
 * A measurable skill inside a topic, loaded from data/skills.json.
 * `prerequisite_skill_keys` lets the engine probe a weaker prerequisite after repeated misses.
 */

const mongoose = require('mongoose');
const { SKILL_TYPE } = require('../config/assessment');
const { baseOptions } = require('./_shared');

const KEY_PATTERN = /^[a-z0-9][a-z0-9_.]*$/;

const skillSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true, lowercase: true, match: KEY_PATTERN },
    topic_key: { type: String, required: true, trim: true, lowercase: true, index: true },
    skill_name: { type: String, required: true, trim: true, maxlength: 150 },
    skill_type: { type: String, required: true, enum: Object.values(SKILL_TYPE) },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    prerequisite_skill_keys: { type: [String], default: [] },
    order: { type: Number, default: 0 },
  },
  baseOptions()
);

skillSchema.index({ topic_key: 1, order: 1 });

module.exports = mongoose.models.Skill || mongoose.model('Skill', skillSchema);
