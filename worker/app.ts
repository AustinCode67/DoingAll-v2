import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { DbError } from './db/types';
import { MAX_BODY_BYTES } from './lib/config';
import { ApiError, errorResponse } from './lib/errors';
import { dbProvider, neonDbFactory, type DbFactory } from './middleware/db';
import { originGuard } from './middleware/origin-guard';
import { rateLimit, userOrIp } from './middleware/rate-limit';
import { requestContext } from './middleware/request-context';
import { loadSession } from './middleware/session';
import { authRoutes } from './routes/auth';
import { aiUsageRoutes } from './routes/ai';
import { demoRoutes } from './routes/demo';
import { organizationRoutes, workspaceRoutes } from './routes/organizations';
import { acceptRoutes } from './routes/team';
import { systemRoutes } from './routes/system';
import type { AppEnv } from './types';

export interface AppDeps {
  /** How to get a database for a request. Tests pass PGlite; production uses Neon over HTTP. */
  getDb?: DbFactory;
}

/** Postgres errors that mean "the database is not reachable right now" rather than a bug. */
function isUnavailable(err: DbError): boolean {
  return err.code === 'DB_TIMEOUT' || err.code === 'DB_UNAVAILABLE' || err.code.startsWith('08') || err.code === '57P01' || err.code === '53300';
}

export function createApp({ getDb = neonDbFactory }: AppDeps = {}) {
  const app = new Hono<AppEnv>();

  // Order matters: ID + headers -> database handle -> CSRF origin check -> body size limit.
  app.use('*', requestContext);
  app.use('/api/*', dbProvider(getDb));
  app.use('/api/*', originGuard);
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => errorResponse(c, 413, 'PAYLOAD_TOO_LARGE', 'The request is too large.'),
    }),
  );

  app.route('/api', systemRoutes);

  // Versioned API: resolve the session, then rate-limit per user (or per IP when anonymous).
  app.use('/api/v1/*', loadSession);
  app.use('/api/v1/*', rateLimit('API_LIMITER', userOrIp));
  app.route('/api/v1/auth', authRoutes);
  app.route('/api/v1/demo', demoRoutes);
  app.route('/api/v1/organizations', organizationRoutes);
  app.route('/api/v1/organizations/:orgId', workspaceRoutes);
  app.route('/api/v1/invitations', acceptRoutes);
  app.route('/api/v1/ai', aiUsageRoutes);

  app.notFound((c) =>
    c.req.path === '/api' || c.req.path.startsWith('/api/')
      ? errorResponse(c, 404, 'NOT_FOUND', 'Endpoint not found')
      : c.text('Not found', 404),
  );

  app.onError((err, c) => {
    if (err instanceof ApiError) return errorResponse(c, err.status, err.code, err.message, err.details);
    if (err instanceof DbError) {
      // Only the SQLSTATE is logged: never SQL text, parameters or server messages.
      console.error(JSON.stringify({ event: 'db_error', requestId: c.get('requestId'), code: err.code, constraint: err.constraint }));
      if (isUnavailable(err)) {
        return errorResponse(c, 503, 'SERVICE_UNAVAILABLE', 'The database is waking up or briefly unavailable. Please try again in a moment.');
      }
    } else {
      // Log only the error class: messages can contain SQL, input or provider details.
      console.error(JSON.stringify({ event: 'unhandled_error', requestId: c.get('requestId'), name: err.name }));
    }
    return errorResponse(c, 500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  });

  return app;
}
