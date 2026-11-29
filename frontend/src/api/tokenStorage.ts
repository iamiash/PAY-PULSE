import type { UserOut } from './types';

const ACCESS_TOKEN_KEY = 'paypulse_access_token';
const REFRESH_TOKEN_KEY = 'paypulse_refresh_token';
const SESSION_ID_KEY = 'paypulse_session_id';
const USER_KEY = 'paypulse_user';

// Backward-compatible old keys from previous frontend
const LEGACY_ACCESS_KEYS = ['paypulse_token', 'token', 'access_token'];

export interface StoredAuthState {
  accessToken: string | null;
  refreshToken: string | null;
  sessionId: string | null;
  user: UserOut | null;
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
    return localStorage.getItem(ACCESS_TOKEN_KEY) || LEGACY_ACCESS_KEYS.map((k) => localStorage.getItem(k)).find(Boolean) || null;
  },

  getRefreshToken(): string | null {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  },

  getSessionId(): string | null {
    return localStorage.getItem(SESSION_ID_KEY);
  },

  getUser(): UserOut | null {
    return safeParse<UserOut>(localStorage.getItem(USER_KEY));
  },

  getState(): StoredAuthState {
    return {
      accessToken: this.getAccessToken(),
      refreshToken: this.getRefreshToken(),
      sessionId: this.getSessionId(),
      user: this.getUser(),
    };
  },

  setAuth(input: { accessToken: string; refreshToken?: string | null; sessionId?: string | null; user?: UserOut | null }) {
    localStorage.setItem(ACCESS_TOKEN_KEY, input.accessToken);
    // keep legacy keys only for old components while migration is ongoing
    localStorage.setItem('paypulse_token', input.accessToken);
    localStorage.setItem('token', input.accessToken);
    localStorage.setItem('access_token', input.accessToken);

    if (input.refreshToken !== undefined && input.refreshToken !== null) {
      localStorage.setItem(REFRESH_TOKEN_KEY, input.refreshToken);
    }
    if (input.sessionId !== undefined && input.sessionId !== null) {
      localStorage.setItem(SESSION_ID_KEY, input.sessionId);
    }
    if (input.user !== undefined && input.user !== null) {
      localStorage.setItem(USER_KEY, JSON.stringify(input.user));
    }
  },

  setAccessToken(token: string) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
    localStorage.setItem('paypulse_token', token);
    localStorage.setItem('token', token);
    localStorage.setItem('access_token', token);
  },

  clear() {
    [ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, SESSION_ID_KEY, USER_KEY, ...LEGACY_ACCESS_KEYS].forEach((k) => localStorage.removeItem(k));
  },
};

export default tokenStorage;
