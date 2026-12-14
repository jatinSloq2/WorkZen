import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '@/lib/api-client';

/**
 * Puts server field errors on their inputs and returns the message to show above the form
 * (undefined when every error landed on a field).
 */
export function applyApiError<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
): string | undefined {
  if (!(err instanceof ApiError)) return 'Something went wrong. Try again.';
  let placed = false;
  for (const [field, messages] of Object.entries(err.fieldErrors ?? {})) {
    if (field === '_' || !messages[0]) continue;
    setError(field as Path<T>, { message: messages[0] });
    placed = true;
  }
  return placed ? undefined : err.message;
}
