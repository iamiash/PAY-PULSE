type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown): UnknownRecord =>
  typeof value === 'object' && value !== null ? (value as UnknownRecord) : {};

export const getApiErrorMessage = (error: unknown): string | undefined => {
  const response = asRecord(asRecord(error).response);
  const data = asRecord(response.data);
  const nestedError = asRecord(data.error);
  const message = nestedError.message ?? data.detail;
  return typeof message === 'string' && message.length > 0 ? message : undefined;
};
