/** Base class for errors that are safe to show to the API client. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

/** Raised when a single document cannot be processed. Caught per-document; never fails the whole request. */
export class DocumentProcessingError extends Error {
  constructor(
    message: string,
    public readonly code: 'UNSUPPORTED_TYPE' | 'CONTENT_MISMATCH' | 'UNREADABLE' | 'EMPTY' | 'TOO_LARGE',
  ) {
    super(message);
    this.name = 'DocumentProcessingError';
  }
}

export class LlmError extends AppError {
  constructor(message: string, details?: unknown) {
    super(502, 'LLM_ERROR', message, details);
  }
}
