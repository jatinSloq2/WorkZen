import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors';
import { resolveSession } from '../modules/auth/session.service';

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const auth = await resolveSession(req);
  if (!auth) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  req.auth = auth;
  next();
};
