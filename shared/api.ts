// Types shared by the React app (src/) and the Worker (worker/).

export interface HealthResponse {
  status: 'ok';
  version: string;
}

/** Machine-readable error codes. Each maps to one HTTP status (see worker/lib/errors.ts users). */
export type ErrorCode =
  | 'VALIDATION_FAILED' // 400
  | 'UNAUTHORIZED' // 401: no valid session
  | 'INVALID_CREDENTIALS' // 401: login failed (same answer for unknown email and wrong password)
  | 'FORBIDDEN' // 403: signed in, but not allowed
  | 'ORIGIN_REJECTED' // 403: write request not from the app's own origin (CSRF protection)
  | 'CONTENT_TYPE_REJECTED' // 403: write request with a non-JSON body (CSRF protection)
  | 'NOT_FOUND' // 404
  | 'EMAIL_TAKEN' // 409
  | 'PAYLOAD_TOO_LARGE' // 413
  | 'RATE_LIMITED' // 429 (+ Retry-After)
  | 'INTERNAL_ERROR' // 500
  | 'SERVICE_UNAVAILABLE' // 503: database unavailable or waking up
  | 'DEMO_CAPACITY_REACHED'; // 503: too many live demos right now

export interface ValidationIssue {
  path: string; // e.g. "password"
  message: string;
}

/** Every API error uses this shape. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: ValidationIssue[];
    requestId: string;
  };
}

export type Role = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  isDemo: boolean;
  /** ISO time the demo (and its data) ends; null for real accounts. */
  demoExpiresAt: string | null;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  industry: string;
  role: Role;
  isDemo: boolean;
}

/** Returned by register, login, demo start and GET /auth/me. */
export interface SessionResponse {
  user: AuthUser;
  workspaces: WorkspaceSummary[];
}

export interface DemoResetResponse {
  workspaceId: string;
}
