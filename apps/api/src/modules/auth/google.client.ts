import { env } from '../../config/env';
import { AppError } from '../../lib/errors';

export type GoogleProfile = { subject: string; email: string; name: string };

export const redirectUri = () => `${env.WEB_ORIGIN}/api/v1/auth/google/callback`;

/** A test replaces `profile`. */
export const google = {
  /**
   * The ID token comes straight from Google over TLS in exchange for our secret, so its claims
   * are checked but its signature does not need to be (OpenID Connect Core 3.1.3.7).
   */
  async profile(code: string, verifier: string, nonce: string): Promise<GoogleProfile> {
    const failed = () => new AppError(401, 'GOOGLE_FAILED', 'Google sign-in did not work');
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: redirectUri(),
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw failed();
    const { id_token: token } = (await res.json()) as { id_token?: string };
    const payload = token?.split('.')[1];
    if (!payload) throw failed();
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      iss?: string;
      aud?: string;
      exp?: number;
      nonce?: string;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (
      !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss ?? '') ||
      claims.aud !== env.GOOGLE_CLIENT_ID ||
      (claims.exp ?? 0) * 1000 < Date.now() ||
      claims.nonce !== nonce ||
      !claims.sub ||
      !claims.email ||
      claims.email_verified !== true
    ) {
      throw failed();
    }
    const email = claims.email.toLowerCase();
    return { subject: claims.sub, email, name: (claims.name ?? email.split('@')[0]!).slice(0, 120) };
  },
};
