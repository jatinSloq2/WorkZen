import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, validationError } from '../lib/errors';
import { logger } from '../lib/logger';

export const notFound: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError | undefined;

  if (err instanceof AppError) appError = err;
  else if (err instanceof ZodError) appError = validationError(err);
  else if (err?.type === 'entity.parse.failed')
    appError = new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  else if (err?.type === 'entity.too.large')
    appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');

  if (!appError) {
    (req.log ?? logger).error({ err }, 'Unhandled error');
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on our side',
    });
  }

  return res.status(appError.status).json({
    success: false,
    code: appError.code,
    message: appError.message,
    ...(appError.errors ? { errors: appError.errors } : {}),
  });
};
