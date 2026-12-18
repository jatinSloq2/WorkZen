import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  TwoFactorChallengeDto,
  TwoFactorLoginInput,
  UpdateProfileInput,
  UserDto,
  VerifyEmailInput,
} from '@work/shared';
import { api } from '@/lib/api-client';

type Message = { message: string };

/** A password alone signs in, or (two-factor on) starts a challenge that a code must finish. */
export type LoginResult = { user: UserDto } | TwoFactorChallengeDto;

export const authApi = {
  me: () => api<{ user: UserDto }>('/auth/me').then((r) => r.user),
  login: (body: LoginInput) => api<LoginResult>('/auth/login', { method: 'POST', body }),
  loginWithCode: (body: TwoFactorLoginInput) =>
    api<{ user: UserDto }>('/auth/login/2fa', { method: 'POST', body }).then((r) => r.user),
  logout: () => api<Message>('/auth/logout', { method: 'POST' }),
  register: (body: RegisterInput) => api<Message>('/auth/register', { method: 'POST', body }),
  verifyEmail: (body: VerifyEmailInput) =>
    api<Message>('/auth/verify-email', { method: 'POST', body }),
  resendVerification: (body: ResendVerificationInput) =>
    api<Message>('/auth/resend-verification', { method: 'POST', body }),
  forgotPassword: (body: ForgotPasswordInput) =>
    api<Message>('/auth/forgot-password', { method: 'POST', body }),
  resetPassword: (body: ResetPasswordInput) =>
    api<Message>('/auth/reset-password', { method: 'POST', body }),
  updateProfile: (body: UpdateProfileInput) =>
    api<{ user: UserDto }>('/auth/me', { method: 'PATCH', body }).then((r) => r.user),
  changePassword: (body: ChangePasswordInput) =>
    api<Message>('/auth/change-password', { method: 'POST', body }),
};
