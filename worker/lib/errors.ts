import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ApiErrorBody, ErrorCode, ValidationIssue } from '../../shared/api';
import type { AppEnv } from '../types';

/** An expected error whose message is safe to show to the user. */
export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: ErrorCode;
  readonly details: ValidationIssue[] | undefined;

  constructor(status: ContentfulStatusCode, code: ErrorCode, message: string, details?: ValidationIssue[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorResponse(
  c: Context<AppEnv>,
  status: ContentfulStatusCode,
  code: ErrorCode,
  message: string,
  details?: ValidationIssue[],
) {
  const body: ApiErrorBody = {
    error: { code, message, ...(details ? { details } : {}), requestId: c.get('requestId') },
  };
  return c.json(body, status);
}
