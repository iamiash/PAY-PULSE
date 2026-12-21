import axios from 'axios';

export interface ApiValidationDetail {
  field?: string;
  message: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  request_id?: string;
  details?: ApiValidationDetail[] | Record<string, unknown> | string | null;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

export const isApiErrorEnvelope = (value: unknown): value is ApiErrorEnvelope => {
  return !!value && typeof value === 'object' && 'error' in value && typeof (value as ApiErrorEnvelope).error?.message === 'string';
};

export const getApiErrorCode = (error: unknown): string | undefined => {
  if (axios.isAxiosError(error) && isApiErrorEnvelope(error.response?.data)) return error.response?.data.error.code;
  return undefined;
};

interface ValidationIssue {
  msg?: unknown;
  message?: unknown;
  loc?: unknown;
  field?: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const asValidationIssue = (value: unknown): ValidationIssue =>
  isRecord(value) ? value : {};

export const getApiErrorMessage = (error: unknown, fallback = 'Something went wrong. Please try again.'): string => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    if (isApiErrorEnvelope(data)) return data.error.message || fallback;
    if (typeof data?.detail === 'string') return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((value: unknown) => {
        const issue = asValidationIssue(value);
        return typeof issue.msg === 'string' ? issue.msg : typeof issue.message === 'string' ? issue.message : '';
      }).filter(Boolean).join('\n') || fallback;
    }
    if (typeof data?.message === 'string') return data.message;
    if (error.message) return error.message;
  }
  if (error instanceof Error) return error.message;
  return fallback;
};

export const getApiValidationErrors = (error: unknown): Record<string, string> => {
  if (!axios.isAxiosError(error)) return {};
  const data = error.response?.data;
  const out: Record<string, string> = {};

  if (isApiErrorEnvelope(data)) {
    const details = data.error.details;
    if (Array.isArray(details)) {
      details.forEach((d) => {
        if (d.field) out[d.field] = d.message;
      });
    }
    return out;
  }

  if (Array.isArray(data?.detail)) {
    data.detail.forEach((value: unknown) => {
      const issue = asValidationIssue(value);
      const location = Array.isArray(issue.loc) ? issue.loc : [];
      const key = location.length > 0 ? location[location.length - 1] : issue.field;
      const message = typeof issue.msg === 'string' ? issue.msg : typeof issue.message === 'string' ? issue.message : 'Invalid value';
      if (key !== undefined && key !== null) out[String(key)] = message;
    });
  }
  return out;
};
