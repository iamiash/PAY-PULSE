import type { User } from '../types';
import type { UserOut } from './types';

const USER_KEY = 'paypulse_user';
let accessToken: string | null = null;

export interface StoredAuthState {
  accessToken: string | null;
  user: UserOut | User | null;
}

const safeParse = <T>(raw: string | null): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export const tokenStorage = {
  getAccessToken(): string | null {
    return accessToken;
  },

  getUser<T extends UserOut | User = UserOut>(): T | null {
    return safeParse<T>(localStorage.getItem(USER_KEY));
  },

  getState(): StoredAuthState {
    return { accessToken, user: this.getUser() };
  },

  setAuth(input: { accessToken: string; user?: UserOut | User | null }) {
    accessToken = input.accessToken;
    if (input.user !== undefined && input.user !== null) {
      localStorage.setItem(USER_KEY, JSON.stringify(input.user));
    }
  },

  setAccessToken(token: string) {
    accessToken = token;
  },

  clear() {
    accessToken = null;
    localStorage.removeItem(USER_KEY);
    // Remove legacy bearer-token keys from earlier releases.
    ['paypulse_access_token', 'paypulse_refresh_token', 'paypulse_token', 'token', 'access_token', 'paypulse_session_id'].forEach((key) => {
      localStorage.removeItem(key);
    });
  },
};

export default tokenStorage;
