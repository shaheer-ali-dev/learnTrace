'use strict';

/**
 * models/_shared.js
 * Shared schema options so every model behaves the same way:
 *  - snake_case timestamps (created_at / updated_at) to match the data files
 *  - JSON output uses `id` instead of `_id` and never includes `__v`
 */

const TIMESTAMPS = { createdAt: 'created_at', updatedAt: 'updated_at' };

function jsonTransform(extra) {
  return (doc, ret) => {
    if (ret._id !== undefined) {
      ret.id = ret._id;
      delete ret._id;
    }
    delete ret.__v;
    return extra ? extra(doc, ret) || ret : ret;
  };
}

/** Options for a top-level model. `extra(doc, ret)` can strip or reshape the JSON output. */
function baseOptions(extra) {
  return {
    timestamps: TIMESTAMPS,
    toJSON: { transform: jsonTransform(extra) },
  };
}

module.exports = { TIMESTAMPS, jsonTransform, baseOptions };
