import type { Context } from 'hono';
import type * as z from 'zod/mini';
import type { AppEnv } from '../types';
import { ApiError } from './errors';

/**
 * Parse the JSON body and validate it with a Zod schema. Error details list only field
 * paths and rule messages, never the submitted values (which could be passwords).
 */
export async function parseBody<S extends z.ZodMiniType>(c: Context<AppEnv>, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiError(400, 'VALIDATION_FAILED', 'The request body is not valid JSON.');
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError(
      400,
      'VALIDATION_FAILED',
      'Please check the highlighted fields.',
      result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  return result.data;
}
