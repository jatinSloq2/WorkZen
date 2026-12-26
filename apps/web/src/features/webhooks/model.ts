import type { DeliveryDto, WebhookDto, WebhookEvent } from './api';

export const EVENT_LABELS: Record<WebhookEvent, string> = {
  'issue.created': 'Issue created',
  'issue.updated': 'Issue updated',
  'issue.status_changed': 'Status changed',
  'issue.assigned': 'Issue assigned',
  'comment.added': 'Comment added',
  'blocker.raised': 'Blocker raised',
  'blocker.resolved': 'Blocker resolved',
  'review.requested': 'Review requested',
  'review.decided': 'Review decided',
};

export const WEBHOOK_STATUS = {
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  disabled: { label: 'Disabled', tone: 'neutral' },
} as const satisfies Record<WebhookDto['status'], unknown>;

export const DELIVERY_STATUS = {
  delivered: { label: 'Delivered', tone: 'success' },
  pending: { label: 'Waiting', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
} as const satisfies Record<DeliveryDto['status'], unknown>;

export const eventLabel = (type: string): string =>
  type === 'ping' ? 'Test event' : (EVENT_LABELS[type as WebhookEvent] ?? type);

/** A quick check before sending. The server does the real one, including where the name points. */
export function urlProblem(value: string): string | undefined {
  if (!value.trim()) return undefined;
  try {
    return new URL(value.trim()).protocol === 'https:' ? undefined : 'Use an https address';
  } catch {
    return 'Enter a full https address';
  }
}
