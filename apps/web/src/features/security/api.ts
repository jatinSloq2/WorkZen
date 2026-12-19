import type {
  RecoveryCodesDto,
  SessionDto,
  TwoFactorEnrollmentDto,
  TwoFactorStatusDto,
} from '@work/shared';
import { ApiError, api } from '@/lib/api-client';

type Message = { message: string };

export const securityApi = {
  twoFactorStatus: () => api<{ twoFactor: TwoFactorStatusDto }>('/auth/2fa').then((r) => r.twoFactor),
  startEnrollment: (password: string) =>
    api<{ enrollment: TwoFactorEnrollmentDto }>('/auth/2fa/enroll', {
      method: 'POST',
      body: { password },
    }).then((r) => r.enrollment),
  confirmEnrollment: (code: string) =>
    api<RecoveryCodesDto>('/auth/2fa/confirm', { method: 'POST', body: { code } }),
  disableTwoFactor: (body: { password: string; code: string }) =>
    api<Message>('/auth/2fa/disable', { method: 'POST', body }),
  regenerateRecoveryCodes: (body: { password: string; code: string }) =>
    api<RecoveryCodesDto>('/auth/2fa/recovery-codes', { method: 'POST', body }),

  sessions: () => api<{ sessions: SessionDto[] }>('/auth/sessions').then((r) => r.sessions),
  revokeSession: (id: string) => api<Message>(`/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () =>
    api<Message & { revoked: number }>('/auth/sessions/revoke-others', { method: 'POST' }),

  /** The JSON file itself, not the usual envelope. */
  async downloadMyData() {
    const res = await fetch('/api/v1/auth/me/data-export', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new ApiError(res.status, undefined, json?.message ?? 'The export failed. Try again.');
    }
    return {
      blob: await res.blob(),
      filename:
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ??
        'my-data.json',
    };
  },
};
