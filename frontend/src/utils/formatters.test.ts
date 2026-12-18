import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate, getDaysRemaining, toBackendCycle } from './formatters';

describe('formatCurrency', () => {
  it('formats numbers and numeric strings as USD, and guards invalid input', () => {
    expect(formatCurrency(1234.5)).toBe('$1,234.50');
    expect(formatCurrency('99.9')).toBe('$99.90');
    expect(formatCurrency('not-a-number')).toBe('$0.00');
  });
});

describe('formatDate', () => {
  it('normalizes ISO timestamps and guards missing dates', () => {
    expect(formatDate('2026-01-05T14:30:00Z')).toBe('Jan 5, 2026');
    expect(formatDate(undefined)).toBe('N/A');
  });
});

describe('getDaysRemaining', () => {
  it('returns -1 without a date and counts whole days to the next billing date', () => {
    expect(getDaysRemaining(undefined)).toBe(-1);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const iso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
    expect(getDaysRemaining(iso)).toBe(1);
  });
});

describe('toBackendCycle', () => {
  it('maps legacy dropdown labels to backend billing cycles', () => {
    expect(toBackendCycle('half-yearly')).toBe('Semi-Annual');
    expect(toBackendCycle('monthly')).toBe('Monthly');
    expect(toBackendCycle('annually')).toBe('Yearly');
  });

  it('passes unknown labels through unchanged', () => {
    expect(toBackendCycle('Fortnightly')).toBe('Fortnightly');
  });
});