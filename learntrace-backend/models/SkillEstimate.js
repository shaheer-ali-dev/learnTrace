'use strict';

/**
 * models/SkillEstimate.js
 * Per-skill measurement for ONE assessment: estimate, uncertainty and evidence count,
 * plus the control state the adaptive engine needs (current difficulty, streaks).
 * One document per (assessment, skill), created when the assessment starts.
 *
 * `in_scope` is false for skills a reassessment does not target; they are kept so the
 * report can still compare before and after.
 */

const mongoose = require('mongoose');
const { ESTIMATOR, ADAPTIVE, DIFFICULTY } = require('../config/assessment');
const { baseOptions } = require('./_shared');

const { Schema } = mongoose;

const MAX_RECENT_RESULTS = 5;

const misconceptionCountSchema = new Schema(
  {
    tag: { type: String, required: true },
    count: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const skillEstimateSchema = new Schema(
  {
    assessment_id: { type: Schema.Types.ObjectId, ref: 'Assessment', required: true, index: true },
    skill_key: { type: String, required: true, trim: true },
    topic_key: { type: String, required: true, trim: true },
    in_scope: { type: Boolean, default: true },

    // The measurement.
    estimate: { type: Number, required: true, min: 0, max: 1, default: ESTIMATOR.priorEstimate },
    uncertainty: { type: Number, required: true, min: 0, max: 1, default: ESTIMATOR.priorUncertainty },
    evidence_count: { type: Number, default: 0, min: 0 },
    correct_count: { type: Number, default: 0, min: 0 },
    incorrect_count: { type: Number, default: 0, min: 0 },
    misconceptions: { type: [misconceptionCountSchema], default: [] },

    // Adaptive-engine control state.
    current_difficulty: { type: String, enum: Object.values(DIFFICULTY), default: ADAPTIVE.startDifficulty },
    consecutive_incorrect: { type: Number, default: 0, min: 0 },
    consecutive_incorrect_at_easy: { type: Number, default: 0, min: 0 },
    floor_reached: { type: Boolean, default: false }, // stop probing: failing even easy questions
    recent_results: {
      type: [Boolean], // newest last; used to detect contradictory answer patterns
      default: [],
      validate: {
        validator: (arr) => arr.length <= MAX_RECENT_RESULTS,
        message: `recent_results can hold at most ${MAX_RECENT_RESULTS} entries`,
      },
    },
    last_evidence_at: { type: Date, default: null },
  },
  baseOptions()
);

skillEstimateSchema.index({ assessment_id: 1, skill_key: 1 }, { unique: true });

skillEstimateSchema.statics.MAX_RECENT_RESULTS = MAX_RECENT_RESULTS;

module.exports = mongoose.models.SkillEstimate || mongoose.model('SkillEstimate', skillEstimateSchema);
