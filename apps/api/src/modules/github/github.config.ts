import { env } from '../../config/env';
import { AppError } from '../../lib/errors';

/** A PEM with real or written-out newlines, or the whole PEM in base64. */
const pem = (value: string) =>
  value.includes('BEGIN') ? value.replace(/\\n/g, '\n') : Buffer.from(value, 'base64').toString('utf8');

export function githubConfig() {
  const {
    GITHUB_APP_ID: appId,
    GITHUB_APP_SLUG: slug,
    GITHUB_APP_CLIENT_ID: clientId,
    GITHUB_APP_CLIENT_SECRET: clientSecret,
    GITHUB_APP_PRIVATE_KEY: key,
    GITHUB_WEBHOOK_SECRET: webhookSecret,
    INTEGRATION_ENCRYPTION_KEY: stateKey,
  } = env;
  if (!appId || !slug || !clientId || !clientSecret || !key || !webhookSecret || !stateKey) {
    return null;
  }
  return { appId, slug, clientId, clientSecret, privateKey: pem(key), webhookSecret, stateKey };
}

export function requireGithub() {
  const config = githubConfig();
  if (!config) {
    throw new AppError(503, 'GITHUB_NOT_CONFIGURED', 'GitHub is not set up on this server');
  }
  return config;
}
