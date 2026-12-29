import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ConflictError, EnrollmentCollectionError, NotFoundError, ValidationError } from '../shared/errors.js';

export const apiNotFound: RequestHandler = (_request, _response, next) => {
  next(new NotFoundError('Route not found'));
};

function bodyParserErrorType(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'type' in error ? String(error.type) : undefined;
}

function clientError(error: unknown): { status: number; message: string } | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, statusCode, expose, message } = error as Record<string, unknown>;
  const code = typeof status === 'number' ? status : statusCode;
  if (expose === true && typeof code === 'number' && code >= 400 && code < 500 && typeof message === 'string') {
    return { status: code, message };
  }
  return undefined;
}

function describeFailure(error: unknown): { status: number; body: Record<string, unknown> } {
  if (error instanceof ValidationError) {
    return { status: 400, body: { error: 'validation_error', message: error.message, fieldErrors: error.fieldErrors } };
  }
  if (error instanceof NotFoundError) return { status: 404, body: { error: 'not_found', message: error.message } };
  if (error instanceof ConflictError) return { status: 409, body: { error: 'conflict', message: error.message } };
  if (bodyParserErrorType(error) === 'entity.parse.failed') {
    return { status: 400, body: { error: 'invalid_json', message: 'Request body is not valid JSON' } };
  }
  if (bodyParserErrorType(error) === 'entity.too.large') {
    return { status: 413, body: { error: 'payload_too_large', message: 'Request body is too large' } };
  }
  const client = clientError(error);
  if (client) return { status: client.status, body: { error: 'bad_request', message: client.message } };
  console.error('Unhandled error', error);
  return { status: 500, body: { error: 'internal_error', message: 'Unexpected error' } };
}

// Four parameters are required for Express to treat this as an error handler.
export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  // A failed collection answers exactly what the refusal inside it would, plus `stage`. Everything else is
  // answered as it always was.
  const collection = error instanceof EnrollmentCollectionError;
  const { status, body } = describeFailure(collection ? error.reason : error);
  response.status(status).json(collection ? { ...body, stage: 'collection' } : body);
};
