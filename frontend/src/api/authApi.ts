
import client from './client';
import tokenStorage from './tokenStorage';
import {
  RegisterPayload,
  RegisterResponse,
  LoginPayload,
  LoginResponse,
  ForgotPasswordPayload,
  ResetPasswordPayload,
} from '../types';

const normalizeLoginPayload = (data: LoginPayload) => ({
  identifier: data.identifier || data.user_id || data.email || '',
  password: data.password,
  remember_me: data.remember_me,
  mfa_code: data.mfa_code,
  device_label: navigator?.userAgent?.slice(0, 90) || 'Browser',
});

const normalizeRegisterPayload = (data: RegisterPayload) => ({
  full_name: data.full_name,
  email: data.email,
  password: data.password,
  confirm_password: data.confirm_password || data.password,
  dob: data.dob || null,
  contact_no: data.contact_no || null,
  address: data.address || null,
  country: data.country || null,
  preferred_currency: data.preferred_currency || 'USD',
  accept_terms: data.accept_terms ?? true,
  // Security rule: public registration is always normal USER only. No role field is sent.
});

export const authApi = {
  register: (data: RegisterPayload) =>
    client.post<RegisterResponse>('/auth/register', normalizeRegisterPayload(data)),

  login: async (data: LoginPayload) => {
    const res = await client.post<LoginResponse>('/auth/login', normalizeLoginPayload(data));
    if (res.data?.access_token) {
      tokenStorage.setAuth({
        accessToken: res.data.access_token,
        refreshToken: res.data.refresh_token,
        sessionId: res.data.session_id,
        user: res.data.user as any,
      });
    }
    return res;
  },

  adminLogin: async (data: LoginPayload) => {
    const res = await client.post<LoginResponse>('/auth/admin/login', normalizeLoginPayload(data));
    if (res.data?.access_token) {
      tokenStorage.setAuth({ accessToken: res.data.access_token, refreshToken: res.data.refresh_token, sessionId: res.data.session_id, user: res.data.user as any });
    }
    return res;
  },

  refresh: (refreshToken?: string) => client.post<LoginResponse>('/auth/refresh', refreshToken ? { refresh_token: refreshToken } : {}),
  logout: () => client.post<{ message: string }>('/auth/logout', { refresh_token: tokenStorage.getRefreshToken() }).finally(() => tokenStorage.clear()),

  verifyEmail: (token: string, newEmail?: string) =>
    client.get<{ success: boolean; message: string }>('/auth/verify-email', {
      params: { token, new_email: newEmail },
    }),

  verifyEmailByCode: (email: string, code: string) =>
    client.post<{ message: string }>('/auth/verify-email', { email, code }),

  resendUserId: (email: string) =>
    client.post<{ message: string }>('/auth/resend-user-id', { email }),

  resendVerification: (email: string) =>
    client.post<{ message: string }>('/auth/resend-verification', { email }),

  forgotPassword: (data: ForgotPasswordPayload) =>
    client.post<{ message: string }>('/auth/forgot-password', { email: data.email || data.identifier }),

  // FIX (audit 1.6): validate the link token before rendering the reset form.
  // `GET /auth/reset-password/validate` existed on the backend but was never called.
  validateResetToken: (token: string) =>
    client.get<{ success: boolean; message: string }>('/auth/reset-password/validate', {
      params: { token },
    }),

  // Live password-strength check - the backend owns the password policy.
  passwordStrength: (password: string) =>
    client.post<{ score: number; valid: boolean; message: string; suggestions: string[] }>(
      '/auth/password-strength',
      { password }
    ),

  resetPassword: (data: ResetPasswordPayload) =>
    client.post<{ message: string }>('/auth/reset-password', {
      token: data.token || data.reset_token,
      email: data.email,
      new_password: data.new_password,
      confirm_password: data.confirm_password || data.new_password,
    }),
};

export default authApi;



