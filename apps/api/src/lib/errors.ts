import type { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly errors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function validationError(error: ZodError): AppError {
  const errors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    (errors[key] ??= []).push(issue.message);
  }
  return new AppError(
    422,
    'VALIDATION_FAILED',
    'Check the highlighted fields and try again',
    errors,
  );
}

/** A unique index rejected the write (Prisma code P2002). */
export const isUniqueViolation = (err: unknown): boolean =>
  (err as { code?: string } | null)?.code === 'P2002';

/** A failure tied to one form field, so the screen can show it under that field. */
export const fieldError = (status: number, code: string, field: string, message: string) =>
  new AppError(status, code, message, { [field]: [message] });
