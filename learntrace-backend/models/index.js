'use strict';

/**
 * models/index.js
 * One import for every model:   const { Question, Assessment } = require('../models');
 * initModels() builds all indexes (including the unique ones that protect against duplicate
 * questions and double-submitted answers). Call it once after connecting, e.g. in the seed script.
 */

const Learner = require('./Learner');
const Topic = require('./Topic');
const Skill = require('./Skill');
const Question = require('./Question');
const Assessment = require('./Assessment');
const Response = require('./Response');
const SkillEstimate = require('./SkillEstimate');
const Diagnostic = require('./Diagnostic');
const LearningResource = require('./LearningResource');

const models = {
  Learner,
  Topic,
  Skill,
  Question,
  Assessment,
  Response,
  SkillEstimate,
  Diagnostic,
  LearningResource,
};

async function initModels() {
  await Promise.all(Object.values(models).map((model) => model.init()));
}

module.exports = { ...models, initModels };
