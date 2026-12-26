import { Router, type Request } from 'express';
import {
  createCommentSchema,
  createIssueSchema,
  issueListQuerySchema,
  transitionIssueSchema,
  updateIssueSchema,
  type CreateCommentInput,
  type CreateIssueInput,
  type TransitionIssueInput,
  type UpdateIssueInput,
} from '@work/shared';
import { validationError } from '../../lib/errors';
import { ok } from '../../lib/http';
import type { RateLimitSettings } from '../../middleware/rate-limit';
import { validateBody } from '../../middleware/validate';
import * as comments from '../comments/comments.service';
import * as issues from '../issues/issues.service';
import { authenticateApiKey, caller, need, refuseKeysInQuery } from './public-api.auth';
import { createApiLimiters } from './public-api.limits';
import { openapi } from './public-api.openapi';
import * as reads from './public-api.reads';

const ref = (req: Request) => String(req.params.ref);

/** Plain `text` is accepted as a convenience: one paragraph per line. */
function commentBody(input: unknown) {
  const { text, ...rest } = (input ?? {}) as { text?: unknown; body?: unknown };
  if (typeof text !== 'string' || rest.body !== undefined) return input ?? {};
  const content = text
    .split('\n')
    .map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' }));
  return { ...rest, body: { type: 'doc', content } };
}

export function createPublicApiRouter(settings: RateLimitSettings) {
  const limit = createApiLimiters(settings);
  const r = Router();

  r.use(refuseKeysInQuery);
  r.get('/openapi.json', (_req, res) => void res.json(openapi));
  r.use(limit.badKeys, authenticateApiKey, limit.perKey);

  r.get('/meta', need('issues:read', 'members.view'), async (req, res) => ok(res, await issues.meta(caller(req).ctx)));

  r.get('/projects', need('projects:read', 'members.view'), async (req, res) =>
    ok(res, await reads.listProjects(caller(req), reads.pageLimit(req.query.limit), req.query.cursor)),
  );
  r.get('/projects/:id', need('projects:read', 'members.view'), async (req, res) =>
    ok(res, { project: await reads.getProject(caller(req), String(req.params.id)) }),
  );
  r.get('/members', need('members:read', 'members.view'), async (req, res) =>
    ok(res, await reads.listMembers(caller(req), reads.pageLimit(req.query.limit), req.query.cursor)),
  );

  r.get('/issues', need('issues:read', 'members.view'), async (req, res) => {
    const { limit: size, cursor, ...rest } = req.query;
    const query = issueListQuerySchema.safeParse(rest);
    if (!query.success) throw validationError(query.error);
    ok(res, await reads.listIssues(caller(req), query.data, reads.pageLimit(size), cursor));
  });
  r.get('/issues/:ref', need('issues:read', 'members.view'), async (req, res) =>
    ok(res, { issue: await reads.getIssue(caller(req), ref(req)) }),
  );

  r.post('/issues', need('issues:write', 'issues.create'), validateBody(createIssueSchema), async (req, res) => {
    const who = caller(req);
    const input = { ...(req.body as CreateIssueInput) };
    if (who.projectId) {
      // A parent decides the project, so it is checked against the limit too.
      if (input.parentId) await reads.loadIssue(who, input.parentId);
      if (input.projectId && input.projectId !== who.projectId) await reads.getProject(who, input.projectId);
      input.projectId ??= who.projectId;
    }
    const created = await issues.create(who.ctx, input);
    ok(res, { issue: await reads.getIssue(who, created.id) }, 201);
  });

  r.patch('/issues/:ref', need('issues:write', 'issues.create'), validateBody(updateIssueSchema), async (req, res) => {
    const who = caller(req);
    const input = req.body as UpdateIssueInput;
    const issue = await reads.loadIssue(who, ref(req));
    if (input.parentId) await reads.loadIssue(who, input.parentId);
    await issues.update(who.ctx, issue.id, input);
    ok(res, { issue: await reads.getIssue(who, issue.id) });
  });

  // The existing transition path: workflow rules, review and testing checks all apply.
  r.post(
    '/issues/:ref/transition',
    need('issues:write', 'issues.create'),
    validateBody(transitionIssueSchema),
    async (req, res) => {
      const who = caller(req);
      const issue = await reads.loadIssue(who, ref(req));
      await issues.transition(who.ctx, issue.id, req.body as TransitionIssueInput);
      ok(res, { issue: await reads.getIssue(who, issue.id) });
    },
  );

  r.post('/issues/:ref/comments', need('comments:write', 'comments.create'), async (req, res) => {
    const who = caller(req);
    const input = createCommentSchema.safeParse(commentBody(req.body));
    if (!input.success) throw validationError(input.error);
    const issue = await reads.loadIssue(who, ref(req));
    const comment = await comments.create(who.ctx, issue.id, input.data as CreateCommentInput);
    ok(res, { comment: { id: comment.id, issueId: issue.id } }, 201);
  });

  return r;
}
