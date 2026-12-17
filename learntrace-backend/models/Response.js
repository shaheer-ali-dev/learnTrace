'use strict';

/**
 * models/Response.js
 * One submitted answer. Question details that affect scoring (skill, difficulty, source)
 * are copied onto the response so the evidence stays correct even if the question changes later.
 *
 * The unique index on (assessment_id, sequence) makes a double-submitted answer fail at the
 * database level, which protects against double-clicks and retries.
 */

const mongoose = require('mongoose');
const { INPUT_LIMITS, DIFFICULTY, QUESTION_SOURCE } = require('../config/assessment');
const { baseOptions } = require('./_shared');

const { Schema } = mongoose;

const rubricScoreSchema = new Schema(
  {
    criterion: { type: String, required: true, maxlength: 300 },
    awarded: { type: Number, required: true, min: 0, max: 1 },
    max: { type: Number, required: true, min: 0, max: 1 },
  },
  { _id: false }
);

const evaluationSchema = new Schema(
  {
    method: { type: String, required: true, enum: ['exact', 'numeric', 'rubric', 'none'] },
    rubric_scores: { type: [rubricScoreSchema], default: [] },
    notes: { type: String, default: '', maxlength: 1000 },
    llm_used: { type: Boolean, default: false },
  },
  { _id: false }
);

const estimateSnapshotSchema = new Schema(
  {
    estimate_before: { type: Number, min: 0, max: 1 },
    estimate_after: { type: Number, min: 0, max: 1 },
    uncertainty_after: { type: Number, min: 0, max: 1 },
  },
  { _id: false }
);

const responseSchema = new Schema(
  {
    assessment_id: { type: Schema.Types.ObjectId, ref: 'Assessment', required: true, index: true },
    sequence: { type: Number, required: true, min: 1 }, // 1 = first answer in the session

    question_id: { type: Schema.Types.ObjectId, ref: 'Question', required: true },
    question_key: { type: String, required: true },
    question_source: { type: String, required: true, enum: Object.values(QUESTION_SOURCE) },
    skill_key: { type: String, required: true, index: true },
    topic_key: { type: String, required: true },
    standard_band: { type: String, required: true },
    difficulty_band: { type: String, required: true, enum: Object.values(DIFFICULTY) },

    // Untrusted learner input: length-limited here, escaped on output by the frontend.
    submitted_answer: { type: String, required: true, trim: true, maxlength: INPUT_LIMITS.answerMaxLength },
    working_text: { type: String, default: '', trim: true, maxlength: INPUT_LIMITS.workingTextMaxLength },

    is_correct: { type: Boolean, required: true },
    score: { type: Number, required: true, min: 0, max: 1 }, // 1 = fully correct, partial credit allowed
    matched_misconception_tag: { type: String, default: null },

    response_time_ms: { type: Number, default: null, min: 0 },
    rapid_guess: { type: Boolean, default: false }, // answered suspiciously fast, so weighted less

    evaluation: { type: evaluationSchema, required: true },
    estimate_snapshot: { type: estimateSnapshotSchema, default: null },

    answered_at: { type: Date, default: Date.now },
  },
  baseOptions()
);

responseSchema.index({ assessment_id: 1, sequence: 1 }, { unique: true });
responseSchema.index({ assessment_id: 1, skill_key: 1, sequence: 1 });

module.exports = mongoose.models.Response || mongoose.model('Response', responseSchema);
