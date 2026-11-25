// Input rules for authentication, shared by the API (worker/) and the forms (src/).
// Uses zod/mini: the same Zod engine with a tree-shakable API, keeping the Worker bundle small.
import * as z from 'zod/mini';

export const PASSWORD_MIN_CHARS = 10;
/** bcrypt only uses the first 72 bytes, so longer passwords are rejected, never truncated. */
export const PASSWORD_MAX_BYTES = 72;

export const utf8ByteLength = (value: string) => new TextEncoder().encode(value).length;
const charCount = (value: string) => [...value].length; // counts emoji as one character
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export const PASSWORD_TOO_LONG_MESSAGE =
  `Password is too long: the limit is ${PASSWORD_MAX_BYTES} bytes ` +
  '(72 plain letters or digits; accented letters and emoji count as 2 to 4 bytes each).';

const withinByteLimit = z.refine<string>((v) => utf8ByteLength(v) <= PASSWORD_MAX_BYTES, PASSWORD_TOO_LONG_MESSAGE);

/** Trimmed and lower-cased before it is checked, stored or compared. */
export const emailSchema = z.pipe(
  z.string().check(z.trim(), z.toLowerCase(), z.maxLength(254, 'Email is too long.')),
  z.email('Enter a valid email address.'),
);

export const passwordSchema = z.string().check(
  z.refine((v) => charCount(v) >= PASSWORD_MIN_CHARS, `Use at least ${PASSWORD_MIN_CHARS} characters.`),
  withinByteLimit,
  z.refine((v) => !v.includes('\0') && !LONE_SURROGATE.test(v), 'Password contains characters that cannot be used.'),
);

export const registerSchema = z.object({
  fullName: z.string().check(z.trim(), z.minLength(1, 'Enter your name.'), z.maxLength(120, 'Name is too long.')),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  // Same byte rule as registration: bcrypt would otherwise ignore everything after byte 72.
  password: z.string().check(z.minLength(1, 'Enter your password.'), withinByteLimit),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
