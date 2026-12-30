import { deliverSlack, purgeSlack } from '../modules/slack/slack.deliver';
import { startPollLoop } from './poll';

export async function startSlackDeliveryJob() {
  return startPollLoop({ name: 'slack-deliveries', run: deliverSlack, purge: purgeSlack });
}
