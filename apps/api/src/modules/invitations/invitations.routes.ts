import { Router } from 'express';
import { invitationTokenSchema } from '@work/shared';
import type { Limiters } from '../../middleware/rate-limit';
import { requireAuth } from '../../middleware/require-auth';
import { validateBody } from '../../middleware/validate';
import * as c from './invitations.controller';

/** Mounted at /invitations. The token is the credential, so these routes are not organization-scoped. */
export function createInvitationsRouter(limit: Limiters) {
  const r = Router();
  r.post('/preview', limit.previewInvitation, validateBody(invitationTokenSchema), c.preview);
  r.post(
    '/accept',
    requireAuth,
    limit.acceptInvitation,
    validateBody(invitationTokenSchema),
    c.accept,
  );
  return r;
}
