import type { Request, Response } from 'express';
import type {
  CreateDepartmentInput,
  DepartmentListQuery,
  UpdateDepartmentInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './departments.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<DepartmentListQuery>(req)));
}

export async function create(req: Request, res: Response) {
  ok(
    res,
    { department: await service.create(orgContext(req), req.body as CreateDepartmentInput) },
    201,
  );
}

export async function update(req: Request, res: Response) {
  const department = await service.update(
    orgContext(req),
    String(req.params.departmentId),
    req.body as UpdateDepartmentInput,
  );
  ok(res, { department });
}

export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), String(req.params.departmentId));
  ok(res, { message: 'Department deleted' });
}
