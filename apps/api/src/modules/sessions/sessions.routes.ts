import { Router } from 'express';
import { requireAuth } from '../../middleware/require-auth';
import * as c from './sessions.controller';

/** Mounted on /auth/sessions. A person only ever sees and ends their own sessions. */
export function createSessionsRouter() {
  const r = Router();
  r.use(requireAuth);
  r.get('/', c.list);
  r.post('/revoke-others', c.revokeOthers);
  r.delete('/:sessionId', c.revoke);
  return r;
}
