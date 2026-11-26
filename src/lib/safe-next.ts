/**
 * Where to go after signing in. Only same-site paths are allowed ("/app", "/join"), never
 * "//evil.example" or "https://…", so ?next= cannot be used for an open redirect.
 */
export function safeNext(value: string | null | undefined, fallback = '/app'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}
