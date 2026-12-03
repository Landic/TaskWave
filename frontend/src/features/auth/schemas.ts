import { z } from 'zod';

/** Mirrors the backend policy: 8+ characters, a letter and a digit, at most 72 bytes (bcrypt). */
export const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;

const email = z
  .string()
  .trim()
  .min(1, 'Enter your email')
  .pipe(z.email('Enter a valid email address'));

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password'),
  remember_me: z.boolean(),
});

/** A new password (sign-up, password change). */
export const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`)
  .refine((value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES, {
    message: 'Password is too long',
  })
  .refine((value) => /\p{L}/u.test(value) && /\d/.test(value), {
    message: 'Password must contain at least one letter and one digit',
  });

export const registerSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100, 'Name must be at most 100 characters'),
  email,
  password: newPassword,
  remember_me: z.boolean(),
});

export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
