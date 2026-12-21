import client from './client';
import {
  AdminDashboardMetrics,
  AdminDashboardCharts,
  AdminUserDetailResponse,
  AdminGlobalSubscriptionItem,
  AdminSubscriptionFilterParams,
  AdminSecurityMetrics,
  AdminAuditLogItem,
  AdminSecurityEventItem,
  AdminUserListItem,
} from '../types';

type ApiRecord = Record<string, unknown>;

const asRecord = (value: unknown): ApiRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as ApiRecord)
    : {};

const asRecords = (value: unknown): ApiRecord[] =>
  Array.isArray(value) ? value.map(asRecord) : [];

const firstValue = (...values: unknown[]): unknown =>
  values.find((value) => value !== undefined && value !== null && value !== '') ?? '';

const asText = (value: unknown, fallback = ''): string =>
  String(value || fallback);

const unwrap = (payload: unknown): ApiRecord[] => {
  if (Array.isArray(payload)) return asRecords(payload);
  const record = asRecord(payload);
  return asRecords(record.items ?? record.data ?? record.results);
};

const asNumber = (value: unknown, fallback = 0): number => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const formatDateLike = (value: unknown): string => {
  if (!value) return 'N/A';
  try {
    const dateValue = typeof value === 'string' || typeof value === 'number' ? value : String(value);
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString();
  } catch {
    return String(value);
  }
};

const cardValue = (rawValue: unknown, keys: string[]): number => {
  const raw = asRecord(rawValue);
  if (!rawValue) return 0;
  const totals = asRecord(raw.totals);
  for (const key of keys) {
    if (raw[key] !== undefined) return asNumber(raw[key]);
    if (totals[key] !== undefined) return asNumber(totals[key]);
  }

  const cards = asRecords(raw.cards);
  const found = cards.find((card) => {
    const key = asText(card.key).toLowerCase();
    const label = asText(card.label).toLowerCase().replace(/\s+/g, '_');
    return keys.some((wanted) => wanted.toLowerCase() === key || wanted.toLowerCase() === label);
  });
  return asNumber(found?.value);
};

const normalizeMetrics = (raw: unknown): AdminDashboardMetrics => ({
  total_users: cardValue(raw, ['total_users', 'users_total', 'users']),
  active_users: cardValue(raw, ['active_users', 'users_active', 'active_accounts']),
  inactive_users: cardValue(raw, ['inactive_users', 'users_inactive', 'inactive_accounts']),
  suspended_users: cardValue(raw, ['suspended_users', 'users_suspended', 'suspended_accounts']),
  banned_users: cardValue(raw, ['banned_users', 'users_banned', 'banned_accounts']),
  new_users: cardValue(raw, ['new_users', 'users_new', 'new_accounts']),
  active_subscriptions: cardValue(raw, ['active_subscriptions', 'subscriptions_active']),
  security_alerts: cardValue(raw, ['security_alerts', 'security_open', 'open_security_events', 'unresolved_security_events']),
  failed_logins: cardValue(raw, ['failed_logins']),
  password_resets: cardValue(raw, ['password_resets']),
  email_changes: cardValue(raw, ['email_changes']),
  suspicious_activity: cardValue(raw, ['suspicious_activity']),
  locked_accounts: cardValue(raw, ['locked_accounts']),
});

type ChartPoint = { label: string; value: number };
const points = (value: unknown): ChartPoint[] =>
  asRecords(value).map((point, index) => ({
    label: asText(firstValue(point.label, point.period, point.date, point.month, point.key, index + 1)),
    value: asNumber(firstValue(point.value, point.count, point.total, point.users, point.subscriptions, 0)),
  }));

const normalizeCharts = (rawValue: unknown): AdminDashboardCharts => {
  const raw = asRecord(rawValue);
  const userGrowth = asRecord(raw.user_growth);
  const activeTrend = asRecord(raw.active_users_trend);
  const distribution = asRecords(raw.account_status_distribution ?? raw.status_distribution);
  const revenuePoints = points(raw.revenue_tracked);
  const revenueByLabel = new Map(revenuePoints.map((point) => [point.label.toLowerCase(), point.value]));
  const subscriptionPoints = points(raw.subscription_growth);

  return {
    user_growth: {
      daily: points(userGrowth.daily ?? raw.user_growth_daily ?? raw.user_growth),
      weekly: points(userGrowth.weekly ?? raw.user_growth_weekly ?? raw.user_growth),
      monthly: points(userGrowth.monthly ?? raw.user_growth_monthly ?? raw.user_growth),
    },
    active_users_trend: {
      dau: asNumber(activeTrend.dau),
      wau: asNumber(activeTrend.wau),
      mau: asNumber(activeTrend.mau),
      history: asRecords(activeTrend.history).map((point) => ({
        period: asText(point.period),
        dau: asNumber(point.dau),
        wau: asNumber(point.wau),
        mau: asNumber(point.mau),
      })).length > 0
        ? asRecords(activeTrend.history).map((point) => ({
            period: asText(point.period),
            dau: asNumber(point.dau),
            wau: asNumber(point.wau),
            mau: asNumber(point.mau),
          }))
        : points(raw.user_growth).map((point) => ({
            period: point.label,
            dau: point.value,
            wau: point.value,
            mau: point.value,
          })),
    },
    account_status_distribution: distribution.map((item) => ({
      status: asText(firstValue(item.status, item.label, item.key), 'Unknown'),
      count: asNumber(firstValue(item.count, item.value)),
      color: asText(firstValue(item.color, item.color_hex), '#69DDC9'),
    })),
    subscription_growth: subscriptionPoints.map((point) => ({
      period: point.label,
      subscriptions: point.value,
      revenue: revenueByLabel.get(point.label.toLowerCase()) ?? 0,
    })),
  };
};

const normalizeAction = (statusOrAction: string): string => {
  const value = statusOrAction.toUpperCase();
  if (value === 'ACTIVE') return 'REACTIVATE';
  if (value === 'SUSPENDED') return 'SUSPEND';
  if (value === 'BANNED') return 'BAN';
  return value;
};

const normalizeUser = (userValue: unknown): AdminUserListItem => {
  const user = asRecord(userValue);
  return {
    id: asNumber(user.id),
    user_id: asText(firstValue(user.user_id, user.public_id, user.uid), 'N/A'),
    full_name: asText(firstValue(user.full_name, user.name), 'Unnamed User'),
    email: asText(firstValue(user.email, user.masked_email), 'N/A'),
    role: asText(user.role, 'USER'),
    account_status: asText(firstValue(user.account_status, user.status), 'ACTIVE'),
    email_verified: Boolean(user.email_verified),
    contact_no: typeof user.contact_no === 'string' ? user.contact_no : undefined,
    created_at: formatDateLike(user.created_at),
    last_login_at: typeof user.last_login_at === 'string' ? user.last_login_at : undefined,
    last_seen_at: typeof user.last_seen_at === 'string' ? user.last_seen_at : undefined,
    subscriptions_count: asNumber(user.subscriptions_count),
  };
};

const normalizeSecurityEvent = (eventValue: unknown): AdminSecurityEventItem => {
  const event = asRecord(eventValue);
  return {
    id: asNumber(event.id),
    severity: asText(event.severity, 'LOW'),
    event_type: asText(firstValue(event.event_type, event.type), 'Security Event'),
    description: asText(firstValue(event.description, event.message), 'No description'),
    user_email: typeof event.user_email === 'string' ? event.user_email : undefined,
    ip_address: typeof event.ip_address === 'string' ? event.ip_address : undefined,
    timestamp: formatDateLike(firstValue(event.timestamp, event.created_at)),
    resolved: Boolean(event.resolved),
  };
};

const normalizeAuditLog = (entryValue: unknown): AdminAuditLogItem => {
  const entry = asRecord(entryValue);
  return {
    id: asNumber(entry.id),
    user_id: entry.user_id === undefined ? undefined : asNumber(entry.user_id),
    user_email: typeof entry.user_email === 'string' ? entry.user_email : undefined,
    action: asText(entry.action, 'AUDIT_EVENT'),
    ip_address: typeof (entry.ip_address ?? entry.ip) === 'string' ? String(entry.ip_address ?? entry.ip) : undefined,
    user_agent: typeof entry.user_agent === 'string' ? entry.user_agent : undefined,
    timestamp: formatDateLike(firstValue(entry.timestamp, entry.created_at)),
    details: typeof entry.details === 'string' ? entry.details : undefined,
  };
};

const normalizeGlobalSubscription = (value: unknown): AdminGlobalSubscriptionItem => {
  const item = asRecord(value);
  return {
    id: asNumber(item.id),
    user_id: asText(firstValue(item.user_id, item.public_user_id), 'N/A'),
    user_name: asText(firstValue(item.user_name, item.full_name), 'Unknown User'),
    service: asText(firstValue(item.service, item.name), 'Subscription'),
    plan: asText(firstValue(item.plan, item.plan_type), 'Standard'),
    amount: asNumber(firstValue(item.amount, item.cost)),
    currency: asText(item.currency, 'BDT'),
    next_billing_date: asText(item.next_billing_date, 'N/A'),
    status: asText(item.status, 'Active'),
    payment_type: asText(firstValue(item.payment_type, item.payment_method_type), 'N/A'),
    category: typeof item.category === 'string' ? item.category : asText(asRecord(item.category).name, 'Uncategorized'),
    billing_cycle: asText(firstValue(item.billing_cycle, item.interval), 'Monthly'),
    created_at: formatDateLike(item.created_at),
  };
};

export type NormalizedAdminWalletItem = {
  id: number;
  user_id: string;
  user_name: string;
  type: string;
  provider: string;
  masked_identifier: string;
  status: string;
  created_at: string;
  updated_at?: string;
  subscriptions_count?: number;
};

const normalizeWalletItem = (itemValue: unknown): NormalizedAdminWalletItem => {
  const item = asRecord(itemValue);
  const owner = asRecord(item.owner);
  const kind = asText(firstValue(item.type, item.kind, item.payment_type), 'card').toLowerCase();
  const label = firstValue(item.provider, item.label, item.detail, item.network, item.bank_name);
  const isDefault = Boolean(item.is_default || item.is_primary);
  const isActive = item.is_active !== false && item.status !== 'INACTIVE';

  return {
    id: asNumber(item.id),
    user_id: asText(firstValue(item.user_id, item.owner_user_id, item.public_id, owner.public_id), 'N/A'),
    user_name: asText(firstValue(item.user_name, item.owner_name, owner.full_name), 'Unknown User'),
    type: kind === 'mobile' || kind === 'mfs' ? 'mobile_banking' : kind,
    provider: asText(label, 'Payment Method'),
    masked_identifier: asText(firstValue(item.masked_identifier, item.masked_card, item.masked_account, item.mobile_number, item.last4), '••••'),
    status: isDefault ? 'DEFAULT' : isActive ? 'ACTIVE' : asText(item.status, 'INACTIVE'),
    created_at: asText(item.created_at, new Date().toISOString()),
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : undefined,
    subscriptions_count: asNumber(item.subscriptions_count),
  };
};

const normalizeUserDetail = (rawValue: unknown): AdminUserDetailResponse => {
  const raw = asRecord(rawValue);
  const overview = asRecord(raw.overview);
  const user = asRecord(firstValue(raw.overview, raw.user, raw));
  const stats = asRecord(raw.stats);
  const paymentMethods = asRecords(raw.payment_methods);

  const banks = paymentMethods
    .filter((method) => {
      const kind = asText(firstValue(method.kind, method.type)).toLowerCase();
      return kind.includes('bank') && !kind.includes('mobile');
    })
    .map((method) => ({
      id: asNumber(method.id),
      bank_name: asText(firstValue(method.bank_name, method.label, method.detail), 'Bank Account'),
      masked_account: asText(firstValue(method.masked_account, method.masked_identifier, method.last4), '••••'),
    }));

  const cards = paymentMethods
    .filter((method) => asText(firstValue(method.kind, method.type)).toLowerCase().includes('card'))
    .map((method) => ({
      id: asNumber(method.id),
      card_title: asText(firstValue(method.card_title, method.label, method.detail), 'Payment Card'),
      masked_card: asText(firstValue(method.masked_card, method.masked_identifier, method.last4), '••••'),
      type: asText(firstValue(method.network, method.kind, method.type), 'Card'),
    }));

  const mobiles = paymentMethods
    .filter((method) => {
      const kind = asText(firstValue(method.kind, method.type)).toLowerCase();
      return kind.includes('mobile') || kind.includes('mfs');
    })
    .map((method) => ({
      id: asNumber(method.id),
      provider: asText(firstValue(method.provider, method.label, method.detail), 'Mobile Banking'),
      mobile_number: asText(firstValue(method.mobile_number, method.masked_identifier, method.last4), '••••'),
    }));

  const subscriptions = unwrap(raw.subscriptions).map((subscription) => {
    const category = asRecord(subscription.category);
    return {
      id: asNumber(subscription.id),
      name: asText(subscription.name, 'Subscription'),
      category: typeof subscription.category === 'object' && subscription.category !== null
        ? asText(category.name, 'Uncategorized')
        : asText(subscription.category, 'Uncategorized'),
      plan_type: asText(firstValue(subscription.plan_type, subscription.plan), 'Standard'),
      cost: asNumber(subscription.cost),
      currency: asText(subscription.currency, 'BDT'),
      billing_cycle: asText(subscription.billing_cycle, 'Monthly'),
      status: asText(subscription.status, 'Active'),
      next_billing_date: asText(subscription.next_billing_date, 'N/A'),
    };
  });

  const activity = unwrap(raw.recent_audit ?? raw.activity).map((entry) => ({
    event: asText(firstValue(entry.action, entry.event), 'Activity'),
    timestamp: formatDateLike(firstValue(entry.timestamp, entry.created_at)),
    ip: asText(firstValue(entry.ip, entry.ip_address), 'N/A'),
  }));
  const security = unwrap(raw.security_events ?? raw.security).map((event) => ({
    id: asNumber(event.id),
    event_type: asText(firstValue(event.event_type, event.type), 'Security Event'),
    severity: asText(event.severity, 'LOW'),
    description: asText(firstValue(event.description, event.message), 'No description'),
    timestamp: formatDateLike(firstValue(event.timestamp, event.created_at)),
  }));
  const audit = unwrap(raw.recent_audit ?? raw.audit).map((entry) => ({
    id: asNumber(entry.id),
    action: asText(entry.action, 'AUDIT_EVENT'),
    resource_type: asText(firstValue(entry.resource_type, entry.resource), 'SYSTEM'),
    timestamp: formatDateLike(firstValue(entry.timestamp, entry.created_at)),
    status: asText(entry.status, 'RECORDED'),
  }));

  return {
    overview: {
      user_id: asText(firstValue(user.user_id, user.public_id), 'N/A'),
      full_name: asText(firstValue(user.full_name, user.name), 'User Account'),
      masked_email: asText(firstValue(overview.masked_email, user.masked_email, user.email), 'N/A'),
      masked_contact: asText(firstValue(overview.masked_contact, user.masked_contact, user.contact_no), 'N/A'),
      account_status: asText(firstValue(user.account_status, user.status), 'ACTIVE'),
      role: asText(user.role, 'USER'),
      created_at: formatDateLike(user.created_at),
      last_login: formatDateLike(firstValue(user.last_login_at, user.last_login)),
      last_active: formatDateLike(firstValue(user.last_seen_at, stats.last_activity, user.last_active)),
      email_verified: Boolean(user.email_verified),
    },
    subscriptions,
    wallet: { banks, cards, mobiles },
    activity,
    security,
    audit,
  };
};

export const adminApi = {
  getMetrics: async () => {
    const res = await client.get<unknown>('/admin/dashboard/metrics');
    return { ...res, data: normalizeMetrics(res.data) };
  },

  getSecurityMetrics: async () => client.get<AdminSecurityMetrics>('/admin/security/metrics'),

  getCharts: async () => {
    const res = await client.get<unknown>('/admin/dashboard/charts');
    return { ...res, data: normalizeCharts(res.data) };
  },

  getUsers: async (params?: { search?: string; status?: string; page?: number }) => {
    const status = params?.status && !['ALL', 'VERIFIED', 'UNVERIFIED'].includes(params.status) ? params.status : undefined;
    const verified = params?.status === 'VERIFIED' ? true : params?.status === 'UNVERIFIED' ? false : undefined;
    const res = await client.get<unknown>('/admin/users', {
      params: { page_size: 200, ...params, status, verified, q: params?.search || undefined },
    });
    return { ...res, data: unwrap(res.data).map(normalizeUser) };
  },

  updateUserStatus: async (userId: number, status: string, reason?: string) =>
    client.post(`/admin/users/${userId}/action`, {
      action: normalizeAction(status),
      reason: reason || '',
      notify_user: true,
    }),

  getUserDetails: async (userId: number) => {
    const res = await client.get<unknown>(`/admin/users/${userId}`);
    return { ...res, data: normalizeUserDetail(res.data) };
  },

  getSubscriptions: async (params?: AdminSubscriptionFilterParams | Record<string, unknown>) => {
    const filter = params ?? {};
    const res = await client.get<unknown>('/admin/subscriptions', {
      params: {
        page_size: 200,
        ...filter,
        q: ('user' in filter ? filter.user : undefined) || ('service' in filter ? filter.service : undefined),
      },
    });
    return { ...res, data: unwrap(res.data).map(normalizeGlobalSubscription) };
  },

  getWallet: async (params?: { search?: string; type?: string; user_id?: number }) => {
    const kind = params?.type && params.type !== 'ALL' ? params.type : undefined;
    const res = await client.get<unknown>('/admin/wallet', {
      params: { page: 1, page_size: 200, q: params?.search || undefined, kind, user_id: params?.user_id },
    });
    return { ...res, data: unwrap(res.data).map(normalizeWalletItem) };
  },

  getSecurityEvents: async () => {
    const res = await client.get<unknown>('/admin/security/events');
    return { ...res, data: unwrap(res.data).map(normalizeSecurityEvent) };
  },

  getAuditLogs: async () => {
    const res = await client.get<unknown>('/admin/audit-logs');
    return { ...res, data: unwrap(res.data).map(normalizeAuditLog) };
  },

  getSettings: async () => client.get('/admin/settings'),
  updateSettings: async (payload: unknown) => {
    const values = asRecord(payload);
    return client.patch('/admin/settings', 'values' in values ? payload : { values: payload });
  },
  getCategories: async () => client.get('/admin/categories'),
  createCategory: async (data: { name: string; description?: string; color?: string; icon?: string }) =>
    client.post('/admin/categories', { ...data, color_hex: data.color }),
  updateCategory: async (id: number, data: { name?: string; description?: string; color?: string; icon?: string; is_active?: boolean }) =>
    client.patch(`/admin/categories/${id}`, { ...data, color_hex: data.color }),
  deleteCategory: async (id: number) => client.delete(`/admin/categories/${id}`),
  getBroadcasts: () => client.get('/admin/broadcasts'),
  createBroadcast: (data: unknown) => client.post('/admin/broadcasts', data),
  audienceCount: (audience: string) => client.get('/admin/broadcasts/audience-count', { params: { audience } }),
  deleteBroadcast: (id: number) => client.delete(`/admin/broadcasts/${id}`),
  resetSetting: (key: string) => client.post(`/admin/settings/reset/${encodeURIComponent(key)}`),
  testEmail: () => client.post('/admin/settings/test-email'),
};

export default adminApi;
