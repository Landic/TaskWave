import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

import { ApiError } from '@/shared/api/errors';

/**
 * Puts server errors into form fields where possible.
 * Returns a message for the form-level alert, or null if every error landed on a field.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  fields: readonly Path<T>[],
  setError: UseFormSetError<T>,
): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';

  if (error.code === 'validation_error') {
    let placed = false;
    for (const [field, message] of Object.entries(error.fieldErrors())) {
      if ((fields as readonly string[]).includes(field)) {
        setError(field as Path<T>, { type: 'server', message });
        placed = true;
      }
    }
    if (placed) return null;
  }

  if (error.status === 429) {
    const retryAfter = error.detailNumber('retry_after');
    const what =
      error.code === 'too_many_attempts'
        ? 'Too many failed sign-in attempts.'
        : 'Too many requests.';
    const wait = retryAfter
      ? `Try again in ${Math.max(1, Math.ceil(retryAfter / 60))} min.`
      : 'Please try again later.';
    return `${what} ${wait}`;
  }
  return error.message;
}

export function attemptsLeftMessage(attemptsLeft: number | undefined): string {
  if (attemptsLeft === undefined) return 'Invalid email or password.';
  if (attemptsLeft === 0) return 'Invalid email or password. No attempts left.';
  const noun = attemptsLeft === 1 ? 'attempt' : 'attempts';
  return `Invalid email or password. ${attemptsLeft} ${noun} left.`;
}
