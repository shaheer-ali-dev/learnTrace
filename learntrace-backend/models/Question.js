'use strict';

/**
 * models/Question.js
 * A validated question (seed or LLM-generated). Mirrors data/questions.json.
 *
 * SECURITY: the answer key, solution, rubric and misconception data must never reach the
 * browser before the learner answers. Two safeguards:
 *   1. toJSON() returns the PUBLIC shape only (id, prompt, answer_type, options without tags),
 *      so an accidental res.json(question) cannot leak anything.
 *   2. Question.toPublic(docOrLeanObject) does the same for .lean() results.
 * Services that need the private fields read them from the document (or use toObject()).
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  DIFFICULTY,
  DIFFICULTY_VALUE,
  ANSWER_TYPE,
  QUESTION_SOURCE,
  VALIDATION_STATUS,
} = require('../config/assessment');
const { TIMESTAMPS, jsonTransform } = require('./_shared');

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const TAG_PATTERN = /^[a-z][a-z0-9_]*$/;
const OPTION_IDS = ['A', 'B', 'C', 'D', 'E', 'F'];

const optionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, enum: OPTION_IDS },
    text: { type: String, required: true, trim: true, maxlength: 300 },
    misconception_tag: { type: String, default: null, trim: true, match: TAG_PATTERN },
  },
  { _id: false }
);

const commonWrongAnswerSchema = new mongoose.Schema(
  {
    value: { type: String, required: true, trim: true, maxlength: 60 },
    misconception_tag: { type: String, default: null, trim: true, match: TAG_PATTERN },
  },
  { _id: false }
);

const rubricItemSchema = new mongoose.Schema(
  {
    criterion: { type: String, required: true, trim: true, maxlength: 300 },
    weight: { type: Number, required: true, min: 0, max: 1 },
  },
  { _id: false }
);

const questionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true, match: KEY_PATTERN },
    skill_key: { type: String, required: true, trim: true, lowercase: true },
    topic_key: { type: String, required: true, trim: true, lowercase: true },
    standard_band: { type: String, required: true, trim: true },
    difficulty_band: { type: String, required: true, enum: Object.values(DIFFICULTY) },
    difficulty_value: {
      type: Number,
      min: 0,
      max: 1,
      default: function defaultDifficultyValue() {
        return DIFFICULTY_VALUE[this.difficulty_band];
      },
    },
    estimated_time_sec: { type: Number, min: 5, max: 1800, default: 75 },

    answer_type: { type: String, required: true, enum: Object.values(ANSWER_TYPE) },
    prompt: { type: String, required: true, trim: true, maxlength: 1000 },
    options: { type: [optionSchema], default: [] }, // multiple choice only
    answer_key: { type: String, required: true, trim: true, maxlength: 60 }, // option id (mcq) or value (numeric)
    accepted_answers: { type: [String], default: [] }, // numeric only
    numeric_tolerance: { type: Number, default: null, min: 0 }, // numeric only
    common_wrong_answers: { type: [commonWrongAnswerSchema], default: [] }, // numeric only
    rubric: { type: [rubricItemSchema], default: [] },
    solution: { type: String, required: true, trim: true, maxlength: 1500 },

    misconception_tags: { type: [String], default: [] }, // derived automatically on validate

    source: { type: String, required: true, enum: Object.values(QUESTION_SOURCE), default: QUESTION_SOURCE.SEED },
    generated_by_model: { type: String, default: null },
    validation_status: { type: String, required: true, enum: Object.values(VALIDATION_STATUS), default: VALIDATION_STATUS.PENDING },
    validation_method: { type: String, default: null },

    // Normalised hash of the prompt: the database itself rejects duplicate questions.
    prompt_hash: { type: String, unique: true, sparse: true },

    // Exposure and performance counters (used to spot too-hard or over-used items).
    times_served: { type: Number, default: 0, min: 0 },
    times_correct: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: TIMESTAMPS,
    toJSON: {
      transform: jsonTransform((doc, ret) => {
        if (doc.$isSubdocument) return ret; // only reshape the question itself
        return publicShape(ret);
      }),
    },
  }
);

// ------------------------------------------------------------------ helpers
function normalisePrompt(prompt) {
  return String(prompt || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function hashPrompt(prompt) {
  return crypto.createHash('sha256').update(normalisePrompt(prompt)).digest('hex');
}

/** The ONLY shape that may be sent to the browser while a question is unanswered. */
function publicShape(source) {
  const id = source.id !== undefined ? source.id : source._id;
  return {
    id: String(id),
    prompt: source.prompt,
    answer_type: source.answer_type,
    options: (source.options || []).map((o) => ({ id: o.id, text: o.text })),
  };
}

// --------------------------------------------------------------- validation
questionSchema.pre('validate', function validateQuestion() {
  const problems = (path, message) => this.invalidate(path, message);

  if (this.answer_type === ANSWER_TYPE.MCQ) {
    const ids = this.options.map((o) => o.id);
    const texts = this.options.map((o) => o.text.toLowerCase());

    if (this.options.length < 2 || this.options.length > 6) problems('options', 'multiple-choice questions need 2 to 6 options');
    if (new Set(ids).size !== ids.length) problems('options', 'option ids must be unique');
    if (new Set(texts).size !== texts.length) problems('options', 'option texts must be unique');
    if (!ids.includes(this.answer_key)) {
      problems('answer_key', 'answer_key must match exactly one option id');
    } else {
      const correct = this.options.find((o) => o.id === this.answer_key);
      if (correct && correct.misconception_tag) problems('options', 'the correct option must not carry a misconception tag');
    }
  } else if (this.answer_type === ANSWER_TYPE.NUMERIC) {
    if (this.options.length > 0) problems('options', 'numeric questions must not have options');
    if (this.accepted_answers.length === 0) {
      problems('accepted_answers', 'numeric questions need at least one accepted answer');
    } else if (!this.accepted_answers.map((a) => String(a).trim()).includes(this.answer_key)) {
      problems('accepted_answers', 'accepted_answers must include the answer_key');
    }
    if (this.numeric_tolerance === null || this.numeric_tolerance === undefined) {
      problems('numeric_tolerance', 'numeric questions need a numeric_tolerance');
    }
  }

  if (this.rubric.length > 0) {
    const total = this.rubric.reduce((sum, r) => sum + r.weight, 0);
    if (Math.abs(total - 1) > 0.001) problems('rubric', `rubric weights must add up to 1 (got ${total.toFixed(3)})`);
  }

  // Keep the tag list consistent with the options and common wrong answers.
  const tags = [
    ...this.options.map((o) => o.misconception_tag),
    ...this.common_wrong_answers.map((c) => c.misconception_tag),
  ].filter(Boolean);
  this.misconception_tags = [...new Set(tags)].sort();

  if (this.prompt) this.prompt_hash = hashPrompt(this.prompt);
});

// ------------------------------------------------------------------ indexes
questionSchema.index({ skill_key: 1, standard_band: 1, difficulty_band: 1, validation_status: 1 });
questionSchema.index({ topic_key: 1, validation_status: 1 });
questionSchema.index({ source: 1, created_at: -1 }); // daily generated-question cap

// -------------------------------------------------------- statics / methods
questionSchema.statics.hashPrompt = hashPrompt;
questionSchema.statics.toPublic = function toPublic(questionOrLean) {
  const plain = typeof questionOrLean.toObject === 'function' ? questionOrLean.toObject() : questionOrLean;
  return publicShape(plain);
};
questionSchema.methods.toPublic = function toPublicMethod() {
  return publicShape(this.toObject());
};

module.exports = mongoose.models.Question || mongoose.model('Question', questionSchema);
