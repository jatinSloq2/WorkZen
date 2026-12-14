import type { Request, Response } from 'express';
import type { PeopleListQuery, SetCapacityInput, UpdateEmployeeProfileInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './people.service';

const memberId = (req: Request) => String(req.params.memberId);

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<PeopleListQuery>(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, { person: await service.get(orgContext(req), memberId(req)) });
}
export async function updateProfile(req: Request, res: Response) {
  const person = await service.updateProfile(
    orgContext(req),
    memberId(req),
    req.body as UpdateEmployeeProfileInput,
  );
  ok(res, { person });
}
export async function getCapacity(req: Request, res: Response) {
  ok(res, { capacity: await service.getCapacity(orgContext(req), memberId(req)) });
}
export async function setCapacity(req: Request, res: Response) {
  const capacity = await service.setCapacity(
    orgContext(req),
    memberId(req),
    req.body as SetCapacityInput,
  );
  ok(res, { capacity });
}
export async function removeCapacity(req: Request, res: Response) {
  const capacity = await service.removeCapacity(
    orgContext(req),
    memberId(req),
    String(req.params.capacityId),
  );
  ok(res, { capacity });
}
