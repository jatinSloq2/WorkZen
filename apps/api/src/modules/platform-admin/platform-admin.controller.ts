import type { Request, Response } from 'express';
import type { PlatformAuditQuery, PlatformMeDto, PlatformOrgListQuery, PlatformReasonBody } from '@work/shared';
import { canPlatform } from '@work/shared';
import { ok } from '../../lib/http';
import { staffOf } from './platform-admin.gate';
import * as service from './platform-admin.service';

const query = <T>(req: Request) => req.parsedQuery as T;
const ip = (req: Request) => req.ip;

export const me = (req: Request, res: Response) => {
  const { staff, user } = staffOf(req);
  const dto: PlatformMeDto = {
    email: user.email,
    name: user.name,
    role: staff.role,
    canSuspend: canPlatform(staff.role, 'platform.suspend'),
  };
  ok(res, dto);
};

export const listOrganizations = async (req: Request, res: Response) =>
  ok(res, await service.listOrganizations(query<PlatformOrgListQuery>(req)));

export const organization = async (req: Request, res: Response) =>
  ok(res, { organization: await service.organizationDetail(staffOf(req), String(req.params.id), ip(req)) });

export const suspend = async (req: Request, res: Response) =>
  ok(res, {
    organization: await service.suspendOrganization(
      staffOf(req),
      String(req.params.id),
      (req.body as PlatformReasonBody).reason,
      ip(req),
    ),
  });

export const reactivate = async (req: Request, res: Response) =>
  ok(res, {
    organization: await service.reactivateOrganization(
      staffOf(req),
      String(req.params.id),
      (req.body as PlatformReasonBody).reason,
      ip(req),
    ),
  });

export const health = async (_req: Request, res: Response) => ok(res, await service.health());
export const usage = async (_req: Request, res: Response) => ok(res, await service.usage());
export const auditTrail = async (req: Request, res: Response) =>
  ok(res, await service.auditTrail(query<PlatformAuditQuery>(req)));
