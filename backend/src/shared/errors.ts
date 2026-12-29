export class ValidationError extends Error {
  constructor(readonly fieldErrors: Record<string, string>) {
    super('Validation failed');
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

/**
 * The collection step of a new member's registration failed, after the member it had created was removed again.
 * It carries the refusal itself, so the answer keeps that refusal's status and message and only adds the stage.
 * The stage is what the screen needs: a duplicate DNI and a refused charge are both conflicts, and without it the
 * screen would have to guess from the message which of the two happened, and so whether to fix the form or retry.
 */
export class EnrollmentCollectionError extends Error {
  constructor(readonly reason: unknown) {
    super(reason instanceof Error ? reason.message : 'The enrollment could not be collected');
    this.name = 'EnrollmentCollectionError';
  }
}
