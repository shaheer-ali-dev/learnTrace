'use strict';

/**
 * utils/AppError.js
 * One error type for the whole API, with one JSON shape for every error response:
 *
 *     { "error": { "code": "NOT_FOUND", "message": "...", "details": [...] } }
 *
 * - Throw `new AppError('CODE', { message, details })` (or a shortcut such as AppError.notFound()).
 * - AppError.fromError(err) converts anything else that can reach the error handler
 *   (Mongoose, Zod, JWT, body-parser, MongoDB network errors, unknown bugs) into an AppError,
 *   so middleware/errorHandler.js stays tiny. Unknown errors become a generic 500 and their
 *   real message is never sent to the client.
 */

// code -> default HTTP status and a safe, client-friendly message.
const ERRORS = Object.freeze({
  BAD_REQUEST: { status: 400, message: 'The request could not be understood.' },
  VALIDATION_ERROR: { status: 400, message: 'Some of the information sent is not valid.' },
  UNAUTHORIZED: { status: 401, message: 'A valid session is required.' },
  FORBIDDEN: { status: 403, message: 'You do not have access to this resource.' },
  NOT_FOUND: { status: 404, message: 'The requested resource was not found.' },
  REQUEST_TIMEOUT: { status: 408, message: 'The request took too long. Please try again.' },
  CONFLICT: { status: 409, message: 'This request conflicts with the current state.' },
  ASSESSMENT_COMPLETED: { status: 409, message: 'This assessment has already been completed.' },
  DUPLICATE_SUBMISSION: { status: 409, message: 'This answer was already submitted.' },
  QUESTION_MISMATCH: { status: 409, message: 'That is not the question currently waiting for an answer.' },
  ASSESSMENT_EXPIRED: { status: 410, message: 'This assessment has expired. Please start a new one.' },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'The request is too large.' },
  UNPROCESSABLE: { status: 422, message: 'The request was understood but could not be processed.' },
  RATE_LIMITED: { status: 429, message: 'Too many requests. Please try again shortly.' },
  INTERNAL_ERROR: { status: 500, message: 'Something went wrong on our side. Please try again.' },
  NO_QUESTIONS_AVAILABLE: { status: 503, message: 'No suitable question is available right now. Please try again.' },
  DATABASE_UNAVAILABLE: { status: 503, message: 'The service is temporarily unavailable. Please try again shortly.' },
  SERVICE_UNAVAILABLE: { status: 503, message: 'The service is temporarily unavailable. Please try again shortly.' },
});

const DB_NETWORK_ERROR_NAMES = new Set([
  'MongoServerSelectionError',
  'MongooseServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoNotConnectedError',
]);

class AppError extends Error {
  /**
   * @param {string} code     one of ERRORS (unknown codes fall back to INTERNAL_ERROR)
   * @param {object} [opts]
   * @param {string} [opts.message]  overrides the default message (must be safe to show the client)
   * @param {*}      [opts.details]  extra safe info, e.g. a list of invalid fields
   * @param {Error}  [opts.cause]    the original error (logged, never sent to the client)
   */
  constructor(code = 'INTERNAL_ERROR', { message, details = null, cause } = {}) {
    const known = Object.prototype.hasOwnProperty.call(ERRORS, code);
    const resolvedCode = known ? code : 'INTERNAL_ERROR';
    const definition = ERRORS[resolvedCode];

    super(message || definition.message, cause ? { cause } : undefined);

    this.name = 'AppError';
    this.code = resolvedCode;
    this.statusCode = definition.status;
    this.details = details;
    // Operational = an expected problem we can describe to the client.
    // INTERNAL_ERROR means a bug: the client only ever sees the generic message.
    this.isOperational = resolvedCode !== 'INTERNAL_ERROR';

    if (Error.captureStackTrace) Error.captureStackTrace(this, AppError);
  }

  /** The exact JSON body sent to the client. Never contains a stack trace. */
  toResponse() {
    const body = { code: this.code, message: this.message };
    if (this.details !== null && this.details !== undefined) body.details = this.details;
    return { error: body };
  }

  // ------------------------------------------------------------- shortcuts
  static badRequest(message, details) {
    return new AppError('BAD_REQUEST', { message, details });
  }

  static validation(details, message) {
    return new AppError('VALIDATION_ERROR', { message, details });
  }

  static unauthorized(message) {
    return new AppError('UNAUTHORIZED', { message });
  }

  static forbidden(message) {
    return new AppError('FORBIDDEN', { message });
  }

  /** AppError.notFound('Assessment') -> "Assessment not found." */
  static notFound(resource) {
    return new AppError('NOT_FOUND', { message: resource ? `${resource} not found.` : undefined });
  }

  static conflict(message, details) {
    return new AppError('CONFLICT', { message, details });
  }

  static internal(message, cause) {
    return new AppError('INTERNAL_ERROR', { message, cause });
  }

  static isAppError(err) {
    return err instanceof AppError;
  }

  // -------------------------------------------------------- error mapping
  /** Turn any thrown value into an AppError. */
  static fromError(err) {
    if (err instanceof AppError) return err;

    const name = err && err.name;

    // Zod: request validation failed.
    if (name === 'ZodError' && Array.isArray(err.issues)) {
      const details = err.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      }));
      return AppError.validation(details);
    }

    // Mongoose: a document failed schema validation.
    if (name === 'ValidationError' && err.errors) {
      const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
      return new AppError('VALIDATION_ERROR', { details, cause: err });
    }

    // Mongoose: an id or value had the wrong type (e.g. a malformed ObjectId in the URL).
    if (name === 'CastError') {
      return new AppError('BAD_REQUEST', { message: `Invalid value for "${err.path}".`, cause: err });
    }

    // MongoDB: unique index violated. A repeated (assessment, sequence) is a double submit.
    if (err && err.code === 11000) {
      const duplicateKeys = Object.keys(err.keyPattern || {});
      if (duplicateKeys.includes('sequence')) return new AppError('DUPLICATE_SUBMISSION', { cause: err });
      return new AppError('CONFLICT', { message: 'That record already exists.', cause: err });
    }

    // MongoDB unreachable.
    if (DB_NETWORK_ERROR_NAMES.has(name)) {
      return new AppError('DATABASE_UNAVAILABLE', { cause: err });
    }

    // jsonwebtoken: bad or expired anonymous session token.
    if (name === 'TokenExpiredError') {
      return new AppError('UNAUTHORIZED', { message: 'Your session has expired.', cause: err });
    }
    if (name === 'JsonWebTokenError' || name === 'NotBeforeError') {
      return new AppError('UNAUTHORIZED', { message: 'Your session is not valid.', cause: err });
    }

    // express.json() body-parser errors.
    if (err && err.type === 'entity.too.large') return new AppError('PAYLOAD_TOO_LARGE', { cause: err });
    if (err && (err.type === 'entity.parse.failed' || err.type === 'charset.unsupported' || err.type === 'encoding.unsupported')) {
      return new AppError('BAD_REQUEST', { message: 'The request body is not valid JSON.', cause: err });
    }

    // Anything else is a bug. The real error is kept as `cause` for the logs only.
    return new AppError('INTERNAL_ERROR', { cause: err });
  }
}

AppError.ERRORS = ERRORS;

module.exports = AppError;
