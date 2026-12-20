import type { Request, Response } from 'express';
import type {
  CreateProjectFromTemplateInput,
  CreateProjectTemplateFromProjectInput,
  ProjectTemplateInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './project-templates.service';
import { createProject } from './project-templates.use.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, { template: await service.get(orgContext(req), String(req.params.templateId)) });
}
export async function create(req: Request, res: Response) {
  ok(res, { template: await service.create(orgContext(req), req.body as ProjectTemplateInput) }, 201);
}
export async function createFromProject(req: Request, res: Response) {
  const template = await service.createFromProject(
    orgContext(req),
    req.body as CreateProjectTemplateFromProjectInput,
  );
  ok(res, { template }, 201);
}
export async function update(req: Request, res: Response) {
  const template = await service.update(
    orgContext(req),
    String(req.params.templateId),
    req.body as ProjectTemplateInput,
  );
  ok(res, { template });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), String(req.params.templateId));
  ok(res, { deleted: true });
}

/** One call: the project, its milestones, fields and starter issues, or nothing. */
export async function createProjectFrom(req: Request, res: Response) {
  const out = await createProject(
    orgContext(req),
    String(req.params.templateId),
    req.body as CreateProjectFromTemplateInput,
  );
  ok(res, out, 201);
}
