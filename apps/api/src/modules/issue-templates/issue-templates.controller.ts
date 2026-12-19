import type { Request, Response } from 'express';
import type {
  IssueTemplateInput,
  IssueTemplateListQuery,
  UseIssueTemplateInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './issue-templates.service';
import { createIssuesFromTemplate } from './issue-templates.use.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<IssueTemplateListQuery>(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, { template: await service.get(orgContext(req), String(req.params.templateId)) });
}
export async function create(req: Request, res: Response) {
  ok(res, { template: await service.create(orgContext(req), req.body as IssueTemplateInput) }, 201);
}
export async function update(req: Request, res: Response) {
  const template = await service.update(
    orgContext(req),
    String(req.params.templateId),
    req.body as IssueTemplateInput,
  );
  ok(res, { template });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), String(req.params.templateId));
  ok(res, { deleted: true });
}

/** One call, one transaction: the first issue and every subtask, or nothing. */
export async function use(req: Request, res: Response) {
  const { user, organization } = orgContext(req);
  const body = req.body as UseIssueTemplateInput;
  const created = await createIssuesFromTemplate({
    organizationId: organization.id,
    templateId: String(req.params.templateId),
    actorUserId: user.id,
    projectId: body.projectId,
    overrides: {
      title: body.title,
      assigneeId: body.assigneeId,
      dueDate: body.dueDate,
      customFields: body.customFields,
    },
  });
  ok(res, { rootKey: created.rootKey, keys: created.keys, issues: created.issues }, 201);
}
