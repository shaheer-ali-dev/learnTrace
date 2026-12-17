'use strict';

/**
 * utils/asyncHandler.js
 * Wraps an Express handler so that a rejected promise (or a thrown error) is passed to
 * next(err) and ends up in the central error handler, instead of crashing the process
 * or leaving the request hanging. Express 4 does not do this for async functions.
 *
 *     router.get('/:id', asyncHandler(controller.getAssessment));
 */

function asyncHandler(handler) {
  if (typeof handler !== 'function') {
    throw new TypeError('asyncHandler expects a function');
  }

  return function wrappedHandler(req, res, next) {
    try {
      Promise.resolve(handler(req, res, next)).catch(next);
    } catch (err) {
      next(err); // synchronous throw
    }
  };
}

module.exports = asyncHandler;
