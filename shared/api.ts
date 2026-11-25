// Types shared by the React app (src/) and the Worker (worker/).

export interface HealthResponse {
  status: 'ok';
  version: string;
}

/** Machine-readable error codes. More codes are added as later phases add routes. */
export type ErrorCode = 'NOT_FOUND' | 'INTERNAL_ERROR';

/** Every API error uses this shape. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown[];
    requestId: string;
  };
}
