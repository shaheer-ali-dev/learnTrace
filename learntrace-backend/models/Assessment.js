'use strict';

/**
 * models/Assessment.js
 * One assessment session (diagnostic or reassessment). The backend owns all session state:
 * the browser never chooses the next question or sees mastery calculations.
 * Per-skill state (estimates, current difficulty, streaks) lives in SkillEstimate.
 */

const mongoose = require('mongoose');
const env = require('../config/env');
const {
  SUBJECT,
  ASSESSMENT_STATUS,
  ASSESSMENT_MODE,
  STOP_REASON,
} = require('../config/assessment');
const { baseOptions } = require('./_shared');

const { Schema } = mongoose;

// A copy of the session-length rules, frozen at creation so later config edits cannot
// change the rules of a session that is already running.
const limitsSchema = new Schema(
  {
    min_questions: { type: Number, required: true, min: 1 },
    max_questions: { type: Number, required: true, min: 1 },
    min_per_skill: { type: Number, required: true, min: 0 },
    max_per_skill: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const assessmentSchema = new Schema(
  {
    learner_id: { type: Schema.Types.ObjectId, ref: 'Learner', required: true, index: true },
    subject: { type: String, required: true, default: SUBJECT },
    topic_key: { type: String, required: true, trim: true, lowercase: true },
    standard_band: { type: String, required: true, trim: true },

    mode: { type: String, required: true, enum: Object.values(ASSESSMENT_MODE), default: ASSESSMENT_MODE.DIAGNOSTIC },
    parent_assessment_id: { type: Schema.Types.ObjectId, ref: 'Assessment', default: null }, // set for reassessments
    focus_skill_keys: { type: [String], default: [] }, // skills a reassessment targets

    status: { type: String, required: true, enum: Object.values(ASSESSMENT_STATUS), default: ASSESSMENT_STATUS.IN_PROGRESS },
    limits: { type: limitsSchema, required: true },

    // The question currently waiting for an answer (so a page refresh shows the same one).
    current_question_id: { type: Schema.Types.ObjectId, ref: 'Question', default: null },
    current_question_served_at: { type: Date, default: null },
    asked_question_ids: { type: [Schema.Types.ObjectId], default: [] }, // never repeat within a session

    answered_count: { type: Number, default: 0, min: 0 },
    generated_count: { type: Number, default: 0, min: 0 }, // LLM questions used (capped per session)
    probe_count: { type: Number, default: 0, min: 0 }, // prerequisite probes used
    stop_reason: { type: String, enum: Object.values(STOP_REASON), default: null },

    started_at: { type: Date, default: Date.now },
    last_activity_at: { type: Date, default: Date.now },
    completed_at: { type: Date, default: null },
    expires_at: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + env.sessionTtlMs),
    },
  },
  baseOptions()
);

assessmentSchema.index({ learner_id: 1, created_at: -1 });
assessmentSchema.index({ status: 1, expires_at: 1 });
assessmentSchema.index({ parent_assessment_id: 1 }, { sparse: true });

assessmentSchema.methods.isExpired = function isExpired(now = new Date()) {
  return this.status === ASSESSMENT_STATUS.EXPIRED || this.expires_at <= now;
};

assessmentSchema.methods.isActive = function isActive(now = new Date()) {
  return this.status === ASSESSMENT_STATUS.IN_PROGRESS && !this.isExpired(now);
};

module.exports = mongoose.models.Assessment || mongoose.model('Assessment', assessmentSchema);
