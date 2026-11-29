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

export const getApiErrorMessage = (error: unknown, fallback = 'Something went wrong. Please try again.'): string => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    if (isApiErrorEnvelope(data)) return data.error.message || fallback;
    if (typeof data?.detail === 'string') return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d: any) => d?.msg || d?.message).filter(Boolean).join('\n') || fallback;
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
    data.detail.forEach((d: any) => {
      const key = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : d.field;
      if (key) out[String(key)] = d.msg || d.message || 'Invalid value';
    });
  }
  return out;
};
