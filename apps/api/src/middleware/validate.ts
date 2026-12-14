import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { validationError } from '../lib/errors';

export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) return next(validationError(result.error));
    req.body = result.data;
    next();
  };
}
