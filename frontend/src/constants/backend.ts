export const API_PREFIX = '/api/v1';

export const USER_ROLES = ['USER', 'ADMIN', 'SUPER_ADMIN'] as const;
export const ACCOUNT_STATUSES = ['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED', 'DEACTIVATED', 'DELETED'] as const;
export const SUBSCRIPTION_STATUSES = ['Active', 'Trial', 'Paused', 'Expired', 'Cancelled', 'Idle'] as const;
export const BILLING_CYCLES = ['Weekly', 'Monthly', 'Quarterly', 'Semi-Annual', 'Yearly', 'One-Time'] as const;
export const BILLING_CYCLE_OPTIONS: { value: string; label: string }[] = [
  { value: 'Weekly', label: 'Weekly' },
  { value: 'Monthly', label: 'Monthly' },
  { value: 'Quarterly', label: 'Quarterly (every 3 months)' },
  { value: 'Semi-Annual', label: 'Half-Yearly (every 6 months)' },
  { value: 'Yearly', label: 'Yearly' },
  { value: 'One-Time', label: 'One-Time / Custom' },
];
export const SUPPORTED_CURRENCIES = ['BDT', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY', 'CNY', 'SGD', 'MYR', 'PKR', 'AED', 'SAR'] as const;
export const CURRENCY_META: Record<string, { symbol: string; name: string }> = {
  BDT: { symbol: '৳', name: 'Bangladeshi Taka' },
  USD: { symbol: '$', name: 'US Dollar' },
  EUR: { symbol: '€', name: 'Euro' },
  GBP: { symbol: '£', name: 'British Pound' },
  INR: { symbol: '₹', name: 'Indian Rupee' },
  CAD: { symbol: 'C$', name: 'Canadian Dollar' },
  AUD: { symbol: 'A$', name: 'Australian Dollar' },
  JPY: { symbol: '¥', name: 'Japanese Yen' },
  CNY: { symbol: '¥', name: 'Chinese Yuan' },
  SGD: { symbol: 'S$', name: 'Singapore Dollar' },
  MYR: { symbol: 'RM', name: 'Malaysian Ringgit' },
  PKR: { symbol: '₨', name: 'Pakistani Rupee' },
  AED: { symbol: 'د.إ', name: 'UAE Dirham' },
  SAR: { symbol: '﷼', name: 'Saudi Riyal' },
};
export const PAYMENT_KINDS = ['bank', 'card', 'mobile'] as const;
export const CARD_NETWORKS = ['Visa', 'Mastercard', 'Amex', 'Discover', 'UnionPay', 'JCB'] as const;
export const CARD_CATEGORIES = ['Credit', 'Debit', 'Prepaid'] as const;
export const MOBILE_PROVIDERS = ['bkash', 'nagad', 'rocket', 'upay'] as const;
export const MOBILE_ACCOUNT_TYPES = ['Personal', 'Merchant', 'Agent'] as const;
export const ADMIN_USER_ACTIONS = ['SUSPEND', 'UNSUSPEND', 'BAN', 'UNBAN', 'DEACTIVATE', 'REACTIVATE', 'VERIFY_EMAIL', 'FORCE_LOGOUT', 'DELETE'] as const;
export const BROADCAST_AUDIENCES = ['all', 'users', 'admins', 'active', 'unverified'] as const;
export const BROADCAST_SEVERITIES = ['info', 'success', 'warning', 'danger'] as const;
export const REPORT_FORMATS = ['pdf', 'csv', 'xlsx', 'json'] as const;
export const ANALYTICS_PERIODS = ['this_month', 'last_month', 'last_3_months', 'this_year', 'last_12_months', 'custom'] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export type PaymentKind = (typeof PAYMENT_KINDS)[number];
export type AdminUserAction = (typeof ADMIN_USER_ACTIONS)[number];
export type ReportFormat = (typeof REPORT_FORMATS)[number];