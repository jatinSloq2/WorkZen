import { deliverDue, purgeDeliveries } from '../modules/webhooks/webhooks.deliver';
import { startPollLoop } from './poll';

// Phase I2: sends due webhooks.

export async function startWebhookDeliveryJob() {
  return startPollLoop({ name: 'webhook-deliveries', run: deliverDue, purge: purgeDeliveries });
}
