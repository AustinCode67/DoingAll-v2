import { Hono } from 'hono';
import type { HealthResponse } from '../shared/api';
import { ApiError, errorResponse } from './lib/errors';
import { APP_VERSION } from './lib/version';
import { requestContext } from './middleware/request-context';
import type { AppEnv } from './types';

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use('*', requestContext);

  // Liveness only: never touches the database, so it stays fast and free.
  app.get('/api/health', (c) => c.json<HealthResponse>({ status: 'ok', version: APP_VERSION }));

  app.notFound((c) =>
    c.req.path === '/api' || c.req.path.startsWith('/api/')
      ? errorResponse(c, 404, 'NOT_FOUND', 'Endpoint not found')
      : c.text('Not found', 404),
  );

  app.onError((err, c) => {
    if (err instanceof ApiError) return errorResponse(c, err.status, err.code, err.message, err.details);
    // Log only the error class: messages can contain SQL, input or provider details.
    console.error(JSON.stringify({ event: 'unhandled_error', requestId: c.get('requestId'), name: err.name }));
    return errorResponse(c, 500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  });

  return app;
}
