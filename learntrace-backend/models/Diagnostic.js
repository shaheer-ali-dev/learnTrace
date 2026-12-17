'use strict';

/**
 * models/Diagnostic.js
 * The final report for one assessment: strengths, likely gaps, evidence and limitations.
 * Wording is deliberately cautious ("likely gap", confidence labels): the app never claims
 * to have proven a learner's mastery from a handful of questions.
 *
 * Each entry in `likely_gaps` has its own `_id`, which is the `gapId` used by
 * GET /api/learning/:gapId to find the learning module for that gap.
 */

const mongoose = require('mongoose');
const {
  SKILL_CLASSIFICATION,
  CONFIDENCE,
  ASSESSMENT_MODE,
} = require('../config/assessment');
const { baseOptions, jsonTransform } = require('./_shared');

const { Schema } = mongoose;

const misconceptionCountSchema = new Schema(
  {
    tag: { type: String, required: true },
    count: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

// Cached explanation and practice for a gap (filled by services/learningPlanner.js).
const learningModuleSchema = new Schema(
  {
    explanation: { type: String, default: '', maxlength: 4000 },
    worked_example: { type: String, default: '', maxlength: 3000 },
    practice_question_keys: { type: [String], default: [] },
    resource_ids: [{ type: Schema.Types.ObjectId, ref: 'LearningResource' }],
    source: { type: String, enum: ['template', 'llm'], default: 'template' },
    generated_at: { type: Date, default: Date.now },
  },
  { _id: false }
);

// One skill's result. Used for strengths, developing skills, likely gaps and unmeasured skills.
const skillResultSchema = new Schema(
  {
    skill_key: { type: String, required: true },
    skill_name: { type: String, required: true },
    classification: { type: String, required: true, enum: Object.values(SKILL_CLASSIFICATION) },
    estimate: { type: Number, required: true, min: 0, max: 1 },
    uncertainty: { type: Number, required: true, min: 0, max: 1 },
    confidence: { type: String, required: true, enum: Object.values(CONFIDENCE) },
    evidence_count: { type: Number, required: true, min: 0 },
    correct_count: { type: Number, required: true, min: 0 },
    evidence: { type: [{ type: String, maxlength: 400 }], default: [] }, // plain-language evidence lines
    misconceptions: { type: [misconceptionCountSchema], default: [] },
    learning_module: { type: learningModuleSchema, default: null },
  },
  { toJSON: { transform: jsonTransform() } } // keeps its own _id, exposed as `id`
);

const evidenceSummarySchema = new Schema(
  {
    questions_answered: { type: Number, default: 0, min: 0 },
    correct_count: { type: Number, default: 0, min: 0 },
    accuracy: { type: Number, default: 0, min: 0, max: 1 },
    total_time_ms: { type: Number, default: 0, min: 0 },
    generated_questions_used: { type: Number, default: 0, min: 0 },
    rapid_guess_count: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

// Filled only for reassessments: how each skill moved compared with the earlier assessment.
const comparisonSchema = new Schema(
  {
    skill_key: { type: String, required: true },
    skill_name: { type: String, required: true },
    before_estimate: { type: Number, min: 0, max: 1 },
    after_estimate: { type: Number, min: 0, max: 1 },
    delta: { type: Number },
    status: { type: String, enum: ['improved', 'unchanged', 'declined'], required: true },
  },
  { _id: false }
);

const diagnosticSchema = new Schema(
  {
    assessment_id: { type: Schema.Types.ObjectId, ref: 'Assessment', required: true, unique: true },
    learner_id: { type: Schema.Types.ObjectId, ref: 'Learner', required: true, index: true },
    topic_key: { type: String, required: true },
    standard_band: { type: String, required: true },
    mode: { type: String, enum: Object.values(ASSESSMENT_MODE), default: ASSESSMENT_MODE.DIAGNOSTIC },

    strengths: { type: [skillResultSchema], default: [] },
    developing: { type: [skillResultSchema], default: [] },
    likely_gaps: { type: [skillResultSchema], default: [] },
    insufficient_evidence: { type: [skillResultSchema], default: [] },

    evidence_summary: { type: evidenceSummarySchema, default: () => ({}) },
    limitations: { type: [{ type: String, maxlength: 400 }], default: [] },

    compared_to_assessment_id: { type: Schema.Types.ObjectId, ref: 'Assessment', default: null },
    comparison: { type: [comparisonSchema], default: [] },

    generated_at: { type: Date, default: Date.now },
  },
  baseOptions()
);

// Look up a gap (and its learning module) by the gap's own id.
diagnosticSchema.index({ 'likely_gaps._id': 1 });

module.exports = mongoose.models.Diagnostic || mongoose.model('Diagnostic', diagnosticSchema);
