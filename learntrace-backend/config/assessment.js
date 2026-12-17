'use strict';

/**
 * config/assessment.js
 * Every tunable number and enum for the rule-based adaptive engine lives here.
 * This is NOT item response theory: it is transparent, rule-based estimation with
 * explicit uncertainty and evidence counts, as the spec describes.
 *
 * Values for difficulty bands must stay in sync with data/questions.json.
 */

function deepFreeze(obj) {
  Object.values(obj).forEach((value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) deepFreeze(value);
  });
  return Object.freeze(obj);
}

const SUBJECT = 'Mathematics';

// ----------------------------------------------------------------- enums
const ASSESSMENT_STATUS = { IN_PROGRESS: 'in_progress', COMPLETED: 'completed', EXPIRED: 'expired' };
const ASSESSMENT_MODE = { DIAGNOSTIC: 'diagnostic', REASSESSMENT: 'reassessment' };

const DIFFICULTY = { EASY: 'easy', MEDIUM: 'medium', HARD: 'hard' };
const DIFFICULTY_ORDER = ['easy', 'medium', 'hard']; // index = ladder position
const DIFFICULTY_VALUE = { easy: 0.25, medium: 0.5, hard: 0.75 };

const ANSWER_TYPE = { MCQ: 'mcq', NUMERIC: 'numeric' };
const SKILL_TYPE = { CONCEPT: 'concept', APPLICATION: 'application', PROBLEM_SOLVING: 'problem-solving' };
const QUESTION_SOURCE = { SEED: 'seed', GENERATED: 'generated' };
const VALIDATION_STATUS = { VALIDATED: 'validated', PENDING: 'pending', REJECTED: 'rejected' };

const SKILL_CLASSIFICATION = {
  STRENGTH: 'strength',
  DEVELOPING: 'developing',
  GAP: 'gap',
  INSUFFICIENT_EVIDENCE: 'insufficient_evidence',
};
const CONFIDENCE = { HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };

const STOP_REASON = {
  ENOUGH_EVIDENCE: 'enough_evidence',
  MAX_QUESTIONS: 'max_questions',
  NO_QUESTIONS_LEFT: 'no_questions_left',
  EXPIRED: 'expired',
};

// ---------------------------------------------------------- session length
const LIMITS = {
  DIAGNOSTIC: {
    minQuestions: 6,
    maxQuestions: 12,
    minQuestionsPerSkill: 2,
    maxQuestionsPerSkill: 4,
  },
  REASSESSMENT: {
    minQuestions: 3,
    maxQuestions: 8,
    minQuestionsPerSkill: 2,
    maxQuestionsPerSkill: 3,
    avoidPreviouslySeenQuestions: true, // fresh items, so improvement is not just memory
  },
  // Stop early once every skill is measured well enough (and minQuestions is met).
  stopWhenAllSkillsUncertaintyAtOrBelow: 0.25,
};

// ------------------------------------------------------ adaptive difficulty
const ADAPTIVE = {
  startDifficulty: DIFFICULTY.MEDIUM,
  stepUpOnCorrect: 1, // move up one band after a correct answer
  stepDownOnIncorrect: 1, // move down one band after an incorrect answer
  consecutiveIncorrectAtEasyToStopSkill: 2, // floor reached: stop probing this skill
};

// -------------------------------------------------- per-skill estimate rules
const ESTIMATOR = {
  priorEstimate: 0.5, // start with no opinion
  priorUncertainty: 0.5,
  minUncertainty: 0.1,
  uncertaintyDecayPerEvidence: 0.7, // uncertainty = prior * 0.7^evidence (floored)
  inconsistencyUncertaintyBump: 0.08, // added when a correct/incorrect pattern contradicts

  learningRate: 0.35,
  // How much each result moves the estimate, by difficulty band.
  // Correct hard answers count most; incorrect easy answers count most.
  correctWeight: { easy: 0.8, medium: 1.0, hard: 1.2 },
  incorrectWeight: { easy: 1.2, medium: 1.0, hard: 0.8 },

  // Suspiciously fast answers are likely guesses, so they count for less.
  rapidGuessMs: 3000,
  rapidGuessWeightMultiplier: 0.5,
  maxRecordedResponseMs: 30 * 60 * 1000,
};

// ------------------------------------------------- report classification
const CLASSIFICATION = {
  minEvidenceToClassify: 2, // fewer answers than this => insufficient_evidence
  strengthMinEstimate: 0.7,
  gapMaxEstimate: 0.4, // between the two => developing
  highConfidenceMaxUncertainty: 0.2,
  mediumConfidenceMaxUncertainty: 0.3, // above this => low confidence
};

// ---------------------------------------------------------- next-question
const SELECTION = {
  // Priority score for choosing which skill to test next.
  skillPriority: {
    uncertaintyWeight: 1.0, // skills we know least about come first
    lowCoverageWeight: 0.5, // skills with fewer questions asked so far
    prerequisiteProbeBonus: 0.3, // boost for weak prerequisites of a failing skill
  },
  // Try each strategy in order until a suitable validated question is found.
  fallbackOrder: [
    'bank_exact', // right skill, standard and difficulty
    'bank_adjacent_difficulty', // right skill and standard, one band away
    'bank_adjacent_standard', // right skill, nearest standard band
    'generate', // ask the LLM (only if enabled and under the quota)
    'bank_any_unseen', // last resort: any unseen validated question in the topic
  ],
};

const PREREQUISITE_PROBE = {
  enabled: true,
  triggerAfterConsecutiveIncorrect: 2,
  maxProbesPerAssessment: 2,
};

// -------------------------------------------------------- reassessment
const REASSESSMENT = {
  improvementDelta: 0.15, // estimate gain that counts as "improved"
  maxAttemptsPerAssessment: 3,
};

// ------------------------------------------------------ request limits
const INPUT_LIMITS = {
  answerMaxLength: 100,
  workingTextMaxLength: 2000,
  displayNameMaxLength: 60,
};

const config = {
  SUBJECT,
  ASSESSMENT_STATUS,
  ASSESSMENT_MODE,
  DIFFICULTY,
  DIFFICULTY_ORDER,
  DIFFICULTY_VALUE,
  ANSWER_TYPE,
  SKILL_TYPE,
  QUESTION_SOURCE,
  VALIDATION_STATUS,
  SKILL_CLASSIFICATION,
  CONFIDENCE,
  STOP_REASON,
  LIMITS,
  ADAPTIVE,
  ESTIMATOR,
  CLASSIFICATION,
  SELECTION,
  PREREQUISITE_PROBE,
  REASSESSMENT,
  INPUT_LIMITS,
};

// Fail loudly at startup if someone edits a value into an impossible state.
function validateConfig(c) {
  const problems = [];
  const between01 = (name, n) => {
    if (typeof n !== 'number' || n < 0 || n > 1) problems.push(`${name} must be between 0 and 1`);
  };

  for (const [mode, l] of Object.entries({ DIAGNOSTIC: c.LIMITS.DIAGNOSTIC, REASSESSMENT: c.LIMITS.REASSESSMENT })) {
    if (l.minQuestions > l.maxQuestions) problems.push(`${mode}: minQuestions exceeds maxQuestions`);
    if (l.minQuestionsPerSkill > l.maxQuestionsPerSkill) problems.push(`${mode}: minQuestionsPerSkill exceeds maxQuestionsPerSkill`);
  }
  if (!c.DIFFICULTY_ORDER.includes(c.ADAPTIVE.startDifficulty)) problems.push('ADAPTIVE.startDifficulty is not a known difficulty');
  c.DIFFICULTY_ORDER.forEach((d) => {
    between01(`DIFFICULTY_VALUE.${d}`, c.DIFFICULTY_VALUE[d]);
    if (c.ESTIMATOR.correctWeight[d] === undefined || c.ESTIMATOR.incorrectWeight[d] === undefined) problems.push(`ESTIMATOR weights missing for ${d}`);
  });
  between01('ESTIMATOR.priorEstimate', c.ESTIMATOR.priorEstimate);
  between01('ESTIMATOR.priorUncertainty', c.ESTIMATOR.priorUncertainty);
  between01('ESTIMATOR.learningRate', c.ESTIMATOR.learningRate);
  if (c.ESTIMATOR.minUncertainty >= c.ESTIMATOR.priorUncertainty) problems.push('ESTIMATOR.minUncertainty must be below priorUncertainty');
  if (c.CLASSIFICATION.gapMaxEstimate >= c.CLASSIFICATION.strengthMinEstimate) problems.push('CLASSIFICATION.gapMaxEstimate must be below strengthMinEstimate');
  if (c.CLASSIFICATION.highConfidenceMaxUncertainty >= c.CLASSIFICATION.mediumConfidenceMaxUncertainty) problems.push('CLASSIFICATION confidence thresholds are out of order');

  if (problems.length) throw new Error(`Invalid assessment config:\n  - ${problems.join('\n  - ')}`);
}

validateConfig(config);

module.exports = deepFreeze(config);
