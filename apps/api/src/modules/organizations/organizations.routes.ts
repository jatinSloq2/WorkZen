import { checkoutSchema, verifyPaymentSchema } from '@work/shared';
import * as payments from '../billing/payments.service';
import type { VerifyPayment } from '../billing/payments.service';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as billing from '../billing/billing.service';
import { Router } from 'express';
import {
  auditListQuerySchema,
  changeRoleSchema,
  createOrganizationSchema,
  invitationListQuerySchema,
  inviteMemberSchema,
  memberListQuerySchema,
  updateOrganizationSchema,
} from '@work/shared';
import { requireOrgMember, requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { requireAuth } from '../../middleware/require-auth';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as audit from '../audit/audit.controller';
import { createAttachmentsRouter } from '../attachments/attachments.routes';
import { createCommentsRouter } from '../comments/comments.routes';
import { createReactionsRouter } from '../reactions/reactions.routes';
import { createTimelineRouter } from '../timeline/timeline.routes';
import { createSubscriptionsRouter } from '../subscriptions/subscriptions.routes';
import { createCustomFieldsRouter } from '../custom-fields/custom-fields.routes';
import { createDepartmentsRouter } from '../departments/departments.routes';
import { createHolidaysRouter } from '../holidays/holidays.routes';
import { createIssuesRouter } from '../issues/issues.routes';
import { createLabelsRouter } from '../labels/labels.routes';
import { createPeopleRouter } from '../people/people.routes';
import { createProjectsRouter } from '../projects/projects.routes';
import { createTeamsRouter } from '../teams/teams.routes';
import { createTimeOffRouter } from '../time-off/time-off.routes';
import { createWorkloadRouter } from '../workload/workload.routes';
import { createNotificationsRouter } from '../notifications/notifications.routes';
import { createOffboardingRouter } from '../offboarding/offboarding.routes';
import { createTwoFactorResetRouter } from '../two-factor-reset/two-factor-reset.routes';
import { createAuditRouter } from '../audit/audit.routes';
import { createWorkspaceExportRouter } from '../workspace-export/workspace-export.routes';
import { createReportsRouter } from '../reports/reports.routes';
import { createCsvImportRouter } from '../csv-import/csv-import.routes';
import { createIssueExportRouter } from '../issue-export/issue-export.routes';
import { createIssueTemplatesRouter } from '../issue-templates/issue-templates.routes';
import { createProjectTemplatesRouter } from '../project-templates/project-templates.routes';
import { createRecurringRouter } from '../recurring/recurring.routes';
// Phase 9
import { createBlockersRouter, createIssueBlockersRouter } from '../blockers/blockers.routes';
import { createDailyUpdatesRouter } from '../daily-updates/daily-updates.routes';
import { createReviewsRouter } from '../reviews/reviews.routes';
import { createTimersRouter } from '../timers/timers.routes';
import { createTimesheetsRouter } from '../timesheets/timesheets.routes';
import { createIssueWorkLogsRouter, createWorkLogsRouter } from '../work-logs/work-logs.routes';
import * as invitations from '../invitations/invitations.controller';
import * as members from '../members/members.controller';
import * as c from './organizations.controller';
// Phases I0 and I1
import { createApiKeysRouter } from '../api-keys/api-keys.routes';
// Phase I2
import { createWebhooksRouter } from '../webhooks/webhooks.routes';
// Phase I3
import { createCalendarFeedsRouter, createCalendarViewRouter } from '../calendar/calendar.routes';
// Phase I4
import { createGithubRouter } from '../github/github.routes';
// Phase I5
import { createSlackRouter } from '../slack/slack.routes';
import { createIntegrationsRouter } from '../integrations/integrations.routes';
// Phase C1
import { createChatRouter } from '../chat/chat.routes';
// Phase 11A
import { issueFilteredListRoute } from '../issue-filter/issue-filter.routes';
import { createSearchRouter } from '../search/search.routes';

/**
 * Request path for everything under /organizations/:orgId:
 * authentication, organization membership, validation, permission, controller.
 */
export function createOrganizationsRouter(limit: Limiters) {
  const r = Router();
  r.use(requireAuth);

  r.get('/', c.list);
  r.post('/', limit.createOrganization, validateBody(createOrganizationSchema), c.create);

  const org = Router({ mergeParams: true });
  org.get('/', c.get);
  org.patch(
    '/',
    validateBody(updateOrganizationSchema),
    requirePermission('org.settings'),
    c.update,
  );
  org.get('/overview', c.overview);
  org.post(
    '/billing/checkout',
    requirePermission('billing.manage'),
    validateBody(checkoutSchema),
    async (req, res) =>
      ok(res, await payments.checkout(orgContext(req).organization.id, req.body.planId, req.body.cycle)),
  );
  org.post(
    '/billing/verify',
    requirePermission('billing.manage'),
    validateBody(verifyPaymentSchema),
    async (req, res) => {
      const id = orgContext(req).organization.id;
      await payments.verify(id, req.body as VerifyPayment);
      ok(res, await billing.overview(id));
    },
  );
  org.get('/billing', requirePermission('billing.manage'), async (req, res) =>
    ok(res, await billing.overview(orgContext(req).organization.id)),
  );

  org.get(
    '/members',
    requirePermission('members.view'),
    validateQuery(memberListQuerySchema),
    members.list,
  );
  org.patch(
    '/members/:memberId',
    validateBody(changeRoleSchema),
    requirePermission('members.manage'),
    members.changeRole,
  );
  // No route-level permission: anyone may remove themselves. The service checks the rest.
  org.delete('/members/:memberId', members.remove);
  org.post(
    '/members/:memberId/transfer-ownership',
    requirePermission('ownership.transfer'),
    members.transferOwnership,
  );

  org.get(
    '/invitations',
    requirePermission('members.manage'),
    validateQuery(invitationListQuerySchema),
    invitations.list,
  );
  org.post(
    '/invitations',
    limit.invite,
    validateBody(inviteMemberSchema),
    requirePermission('members.manage'),
    invitations.invite,
  );
  org.post(
    '/invitations/:invitationId/resend',
    limit.invite,
    requirePermission('members.manage'),
    invitations.resend,
  );
  org.delete('/invitations/:invitationId', requirePermission('members.manage'), invitations.revoke);

  org.get(
    '/activity',
    requirePermission('audit.read'),
    validateQuery(auditListQuerySchema),
    audit.list,
  );

  org.use('/departments', createDepartmentsRouter());
  org.use('/teams', createTeamsRouter());
  org.use('/people', createPeopleRouter());
  org.use('/projects', createProjectsRouter());
  // Comments live under an issue. Mounted before the issues router so Phase 7 changes to
  // issues.routes.ts do not touch it.
  org.use('/issues/:issueRef/comments', createCommentsRouter());
  org.use('/issues/:issueRef/subscription', createSubscriptionsRouter());
  org.use('/issues/:issueRef/timeline', createTimelineRouter());
  org.use('/issues/:issueRef/attachments', createAttachmentsRouter());
  org.use('/issues/:issueRef', createReactionsRouter());
  // Phase 11A: the issue list with a `filter` parameter. Answers only when ?filter= is present and
  // otherwise passes on to the existing list below, which is unchanged.
  org.get('/issues', ...issueFilteredListRoute);
  org.use('/issues', createIssuesRouter());
  org.use('/labels', createLabelsRouter());
  org.use('/custom-fields', createCustomFieldsRouter());
  org.use('/holidays', createHolidaysRouter());
  org.use('/time-off', createTimeOffRouter());
  org.use('/workload', createWorkloadRouter());
  // Phase 11A
  org.use('/search', createSearchRouter());
  // Phase 8B
  org.use('/notifications', createNotificationsRouter());

  // Phase 13A: audit export and retention, under the same /activity path as the list.
  org.use('/activity', createAuditRouter());

  // Phase 9: accountability and time. Own block, appended at the end so merging with the
  // notifications branch is easy.
  org.use('/issues/:issueRef/reviews', createReviewsRouter());
  org.use('/issues/:issueRef/blockers', createIssueBlockersRouter());
  org.use('/issues/:issueRef/work-logs', createIssueWorkLogsRouter());
  org.use('/blockers', createBlockersRouter());
  org.use('/work-logs', createWorkLogsRouter());
  org.use('/timer', createTimersRouter());
  org.use('/timesheets', createTimesheetsRouter());
  org.use('/daily-updates', createDailyUpdatesRouter());

  // Phase 13B
  org.use('/members', createOffboardingRouter());
  org.use('/members', createTwoFactorResetRouter());

  // Phase 12B-3: owner data export
  org.use('/data-exports', createWorkspaceExportRouter());

  // Phase 11B: reports
  org.use('/reports', createReportsRouter(limit));

  // Phase 12: templates, recurring tasks, CSV import and export.
  org.use('/issue-templates', createIssueTemplatesRouter());
  org.use('/project-templates', createProjectTemplatesRouter());
  org.use('/recurring', createRecurringRouter(limit));
  org.use('/projects/:projectId/imports', createCsvImportRouter(limit));
  org.use('/exports/issues', createIssueExportRouter(limit));

  // Phases I0 and I1. Session routes: the public API itself is mounted in app.ts.
  org.use('/integrations', createIntegrationsRouter());
  org.use('/api-keys', createApiKeysRouter());

  // Phase I2: outgoing webhooks.
  org.use('/webhooks', createWebhooksRouter());

  // Phase I3: calendar feeds.
  org.use('/calendar-feeds', createCalendarFeedsRouter());

  // Phase I4: GitHub link.
  org.use('/github', createGithubRouter());

  // Phase I5: Slack notifications.
  org.use('/slack', createSlackRouter());

  // Calendar month view.
  org.use('/calendar', createCalendarViewRouter());

  // Phase C1: team chat and direct messages.
  org.use('/chat', createChatRouter(limit));

  r.use('/:orgId', requireOrgMember, org);
  return r;
}
