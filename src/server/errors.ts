/**
 * Refusals the interface can explain. Anything else is a bug and surfaces as
 * a plain "something went wrong", with no detail sent to the browser.
 */
export const ERROR_STATUS = {
  unauthenticated: 401,
  forbidden: 403,
  notFound: 404,
  invalid: 400,
  conflict: 409,
  lastAdmin: 409,
  alreadyMember: 409,
  credentialRejected: 422,
  sandboxLimit: 409,
  rateLimited: 429,
  notConfigured: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.name = "AppError";
    this.code = code;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
