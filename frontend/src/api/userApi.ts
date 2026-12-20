import client from './client';
import { User, UserUpdate, ChangePasswordReq, ChangeEmailReq, VerifyCredentialsReq } from '../types';

export const userApi = {
  getProfile: () => client.get<User>('/users/me'),
  updateProfile: (data: UserUpdate) => client.patch<User>('/users/me', data),
  summary: () => client.get<Record<string, any>>('/users/me/summary'),
  preferences: () => client.get<Record<string, any>>('/users/me/preferences'),
  updatePreferences: (data: Record<string, any>) => client.patch<Record<string, any>>('/users/me/preferences', data),
  notificationPreferences: () => client.get<Record<string, any>>('/users/me/notification-preferences'),
  updateNotificationPreferences: (data: Record<string, any>) => client.patch<Record<string, any>>('/users/me/notification-preferences', data),
  changeEmail: async (data: ChangeEmailReq) => { await client.post<{ message: string }>('/users/me/change-email', data); return userApi.getProfile(); },
  changePassword: (data: ChangePasswordReq) => client.post<{ message: string }>('/users/me/change-password', data),
  uploadAvatar: (formData: FormData) => client.post<User>('/users/me/avatar', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  deleteAvatar: () => client.delete<User>('/users/me/avatar'),
  verifyCredentials: (data: VerifyCredentialsReq) => client.post<{ valid?: boolean; message: string }>('/users/me/verify-credentials', data),
  mfaSetup: () => client.post<{ secret: string; otpauth_uri: string; qr_svg: string }>('/users/me/mfa/setup'),
  mfaEnable: (code: string) => client.post<{ enabled: boolean; backup_codes: string[] }>('/users/me/mfa/enable', { code }),
  mfaDisable: (current_password: string, code?: string) => client.post<{ message: string }>('/users/me/mfa/disable', { current_password, code }),
  deactivate: (data: VerifyCredentialsReq) => client.post<{ message: string }>('/users/me/deactivate', data),
  deleteAccount: (data: { current_password: string; confirmation: string }) => client.delete<{ message: string }>('/users/me', { data }),
};

export default userApi;

// Enterprise compatibility notes:
// - Preserves old profile, avatar, password, email-change, credential verification, and account deletion calls.
// - Adds backend v2 user summary, preferences, notification preferences, MFA setup, MFA enable/disable, and deactivate support.
// - changeEmail returns the refreshed profile so the old ChangeEmailModal can still update AuthContext with a full User object.
// - All calls use the shared JWT/refresh-token-aware client.
