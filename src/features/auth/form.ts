import { ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/session';
import type { FormError } from '../../components/ui/ErrorSummary';

interface Issue {
  path: readonly PropertyKey[];
  message: string;
}

/**
 * Field ids are `${prefix}-${fieldName}` (e.g. "login-email"), so a schema path or a server
 * validation path maps straight to the input it belongs to.
 */
export function issuesToErrors(issues: readonly Issue[], prefix: string, fields: readonly string[]): FormError[] {
  const seen = new Set<string>();
  const errors: FormError[] = [];
  for (const issue of issues) {
    const name = String(issue.path[0] ?? '');
    const field = fields.includes(name) ? `${prefix}-${name}` : null;
    const key = field ?? issue.message;
    if (seen.has(key)) continue; // one message per field, the first one is the most relevant
    seen.add(key);
    errors.push({ field, message: issue.message });
  }
  // Keep the summary in the same order as the form.
  return errors.sort((a, b) => order(a, fields, prefix) - order(b, fields, prefix));
}

const order = (e: FormError, fields: readonly string[], prefix: string) => (e.field ? fields.indexOf(e.field.slice(prefix.length + 1)) : -1);

/** Server error → form errors. Validation details point at fields; anything else is form-level. */
export function serverErrors(err: unknown, prefix: string, fields: readonly string[]): FormError[] {
  if (err instanceof ApiError && err.code === 'VALIDATION_FAILED' && err.details?.length) {
    return issuesToErrors(
      err.details.map((d) => ({ path: [d.path], message: d.message })),
      prefix,
      fields,
    );
  }
  return [{ field: null, message: errorMessage(err) }];
}

/** The message for one field, for the inline error under the input. */
export const fieldError = (errors: FormError[], id: string) => errors.find((e) => e.field === id)?.message;
