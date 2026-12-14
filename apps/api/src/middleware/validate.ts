import type { Request, RequestHandler } from 'express';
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

/** Validates the query string. Read the result with parsedQuery(req). */
export function validateQuery(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) return next(validationError(result.error));
    req.parsedQuery = result.data;
    next();
  };
}

export const parsedQuery = <T>(req: Request): T => req.parsedQuery as T;
