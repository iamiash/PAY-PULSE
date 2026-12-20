import axios, { AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import tokenStorage from './tokenStorage';
import type { TokenPair } from './types';

interface RetryConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _networkFallbackTried?: boolean;
  _skipAuthRefresh?: boolean;
}

const trimSlash = (value: string) => value.replace(/\/+$/, '');
const envBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const envFallback = import.meta.env.VITE_API_FALLBACK_URL || 'http://localhost:8000/api/v1';
export const API_BASE_URL = trimSlash(envBase);
export const API_FALLBACK_URL = trimSlash(envFallback);

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

const isAbsoluteUrl = (url?: string) => !!url && /^https?:\/\//i.test(url);
const isNetworkFailure = (error: AxiosError) => !error.response && ['ERR_NETWORK', 'ECONNABORTED'].includes(String(error.code || ''));
const canUseFallback = () => typeof window !== 'undefined' && window.location.hostname === 'localhost' && API_BASE_URL.startsWith('/') && !!API_FALLBACK_URL;
const isAuthRefreshRequest = (url?: string) => !!url && url.includes('/auth/refresh');
const isAuthBootstrapRequest = (url?: string) => !!url && (/\/auth\/(login|admin\/login|register|forgot-password|reset-password|verify-email|password-strength)/.test(url));

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStorage.getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshPromise: Promise<TokenPair> | null = null;

const refreshAccessToken = async (): Promise<TokenPair> => {
  if (!refreshPromise) {
    const refreshToken = tokenStorage.getRefreshToken();
    refreshPromise = api
      .post<TokenPair>('/auth/refresh', refreshToken ? { refresh_token: refreshToken } : {}, { _skipAuthRefresh: true } as AxiosRequestConfig)
      .then((res) => {
        const data = res.data;
        tokenStorage.setAuth({
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          sessionId: data.session_id,
          user: data.user,
        });
        window.dispatchEvent(new CustomEvent('paypulse:auth-refreshed', { detail: data }));
        return data;
      })
      .finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
};

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetryConfig | undefined;
    const status = error.response?.status;
    const url = original?.url;

    // Local development safety: if Vite proxy is not active/misconfigured and `/api/v1` gives a browser
    // network error, retry once directly against FastAPI on localhost:8000. This fixes login/register
    // "Network Error" while keeping production relative URLs safe.
    if (original && isNetworkFailure(error) && canUseFallback() && !original._networkFallbackTried && !isAbsoluteUrl(url)) {
      original._networkFallbackTried = true;
      original.baseURL = API_FALLBACK_URL;
      console.warn('[PAY-PULSE API] Vite proxy/network failed; retrying via direct FastAPI URL:', API_FALLBACK_URL);
      return api(original);
    }

    if (
      status === 401 && original && !original._retry && !original._skipAuthRefresh &&
      !isAuthRefreshRequest(url) && !isAuthBootstrapRequest(url) && tokenStorage.getRefreshToken()
    ) {
      original._retry = true;
      try {
        const pair = await refreshAccessToken();
        (original.headers as any) = original.headers || {};
        (original.headers as any).Authorization = `Bearer ${pair.access_token}`;
        return api(original);
      } catch (refreshError) {
        tokenStorage.clear();
        window.dispatchEvent(new CustomEvent('paypulse:auth-expired'));
        return Promise.reject(refreshError);
      }
    }

    if (status === 401 && !isAuthBootstrapRequest(url)) {
      tokenStorage.clear();
      window.dispatchEvent(new CustomEvent('paypulse:auth-expired'));
    }

    return Promise.reject(error);
  }
);

export default api;
