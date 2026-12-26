import { z } from 'zod';

export const WEBHOOK_EVENTS = [
  'issue.created',
  'issue.updated',
  'issue.status_changed',
  'issue.assigned',
  'comment.added',
  'blocker.raised',
  'blocker.resolved',
  'review.requested',
  'review.decided',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const fields = {
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().max(2000),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).transform((e) => [...new Set(e)]),
};
export const createWebhookSchema = z.object({ ...fields, projectId: z.string().uuid().nullish() }).strict();
export const updateWebhookSchema = z.object(fields).partial().strict();
export const webhookSettingsSchema = z.object({ enabled: z.boolean() }).strict();
export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;
export type UpdateWebhookInput = z.infer<typeof updateWebhookSchema>;
