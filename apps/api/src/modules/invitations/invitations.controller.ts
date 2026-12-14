import type { Request, Response } from 'express';
import type { InvitationListQuery, InvitationTokenInput, InviteMemberInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './invitations.service';

// Organization-scoped

export async function invite(req: Request, res: Response) {
  ok(
    res,
    { invitation: await service.invite(orgContext(req), req.body as InviteMemberInput) },
    201,
  );
}

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<InvitationListQuery>(req)));
}

export async function revoke(req: Request, res: Response) {
  await service.revoke(orgContext(req), String(req.params.invitationId));
  ok(res, { message: 'Invitation revoked' });
}

export async function resend(req: Request, res: Response) {
  ok(res, { invitation: await service.resend(orgContext(req), String(req.params.invitationId)) });
}

// Token-based (not organization-scoped)

export async function preview(req: Request, res: Response) {
  ok(res, { invitation: await service.preview((req.body as InvitationTokenInput).token) });
}

export async function accept(req: Request, res: Response) {
  const organization = await service.accept(
    req.auth!.user,
    (req.body as InvitationTokenInput).token,
  );
  ok(res, { organization });
}
