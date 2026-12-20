
import client from './client';
import {
  AdminDashboardMetrics,
  AdminDashboardCharts,
  AdminUserDetailResponse,
  AdminGlobalSubscriptionItem,
  AdminSubscriptionFilterParams,
  AdminSecurityMetrics,
} from '../types';

const unwrap = <T,>(payload: T[] | { items?: T[]; data?: T[]; results?: T[] }): T[] => {
  if (Array.isArray(payload)) return payload;
  return payload?.items || payload?.data || payload?.results || [];
};

const asNumber = (value: any, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const formatDateLike = (value: any) => {
  if (!value) return 'N/A';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString();
  } catch {
    return String(value);
  }
};

const cardValue = (raw: any, keys: string[]) => {
  if (!raw) return 0;
  for (const key of keys) {
    if (raw[key] !== undefined) return asNumber(raw[key]);
    if (raw.totals?.[key] !== undefined) return asNumber(raw.totals[key]);
  }

  const cards = Array.isArray(raw.cards) ? raw.cards : [];
  const found = cards.find((card: any) => {
    const key = String(card.key || '').toLowerCase();
    const label = String(card.label || '').toLowerCase().replace(/\s+/g, '_');
    return keys.some((wanted) => wanted.toLowerCase() === key || wanted.toLowerCase() === label);
  });

  return asNumber(found?.value);
};

const normalizeMetrics = (raw: any): AdminDashboardMetrics => ({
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

const points = (arr: any[] = []) =>
  arr.map((x, i) => ({
    label: String(x.label || x.period || x.date || x.month || x.key || i + 1),
    value: asNumber(x.value ?? x.count ?? x.total ?? x.users ?? x.subscriptions ?? 0),
  }));

const normalizeCharts = (raw: any): AdminDashboardCharts => ({
  user_growth: raw?.user_growth?.daily
    ? raw.user_growth
    : {
        // Real per-bucket series from the backend (no more triplicating monthly).
        daily: points(raw?.user_growth_daily || raw?.user_growth),
        weekly: points(raw?.user_growth_weekly || raw?.user_growth),
        monthly: points(raw?.user_growth_monthly || raw?.user_growth),
      },
  active_users_trend: raw?.active_users_trend || {
    dau: 0,
    wau: 0,
    mau: 0,
    history: points(raw?.user_growth).map((p) => ({ period: p.label, dau: p.value, wau: p.value, mau: p.value })),
  },
  account_status_distribution: (raw?.account_status_distribution || raw?.status_distribution || []).map((x: any) => ({
    status: String(x.status || x.label || x.key || 'Unknown'),
    count: asNumber(x.count ?? x.value),
    color: x.color || x.color_hex || '#69DDC9',
  })),
  subscription_growth: (() => {
    const subPoints = points(raw?.subscription_growth);
    const revPoints = points(raw?.revenue_tracked);
    // Subscription counts and revenue are separate backend series; pair by label.
    const revByLabel = new Map(revPoints.map((p) => [p.label.toLowerCase(), p.value]));
    return subPoints.map((x) => ({
      period: x.label,
      subscriptions: x.value,
      revenue: revByLabel.get(x.label.toLowerCase()) ?? 0,
    }));
  })(),
});

const normalizeAction = (statusOrAction: string) => {
  const v = String(statusOrAction || '').toUpperCase();
  if (v === 'ACTIVE') return 'REACTIVATE';
  if (v === 'SUSPENDED') return 'SUSPEND';
  if (v === 'BANNED') return 'BAN';
  return v;
};

const normalizeUser = (u: any) => ({
  ...u,
  id: asNumber(u?.id),
  user_id: u?.user_id || u?.public_id || u?.uid || 'N/A',
  full_name: u?.full_name || u?.name || 'Unnamed User',
  email: u?.email || u?.masked_email || 'N/A',
  role: String(u?.role || 'USER'),
  account_status: String(u?.account_status || u?.status || 'ACTIVE'),
  email_verified: Boolean(u?.email_verified),
  subscriptions_count: asNumber(u?.subscriptions_count),
  payment_methods_count: asNumber(u?.payment_methods_count),
  active_sessions: asNumber(u?.active_sessions),
});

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

const normalizeWalletItem = (item: any): NormalizedAdminWalletItem => {
  const kind = String(item?.type || item?.kind || item?.payment_type || 'card').toLowerCase();
  const label = item?.provider || item?.label || item?.detail || item?.network || item?.bank_name || 'Payment Method';
  const isDefault = Boolean(item?.is_default || item?.is_primary);
  const isActive = item?.is_active !== false && item?.status !== 'INACTIVE';

  return {
    id: asNumber(item?.id),
    user_id: item?.user_id || item?.owner_user_id || item?.public_id || item?.owner?.public_id || 'N/A',
    user_name: item?.user_name || item?.owner_name || item?.owner?.full_name || 'Unknown User',
    type: kind === 'mobile' || kind === 'mfs' ? 'mobile_banking' : kind,
    provider: String(label || 'Payment Method'),
    masked_identifier: String(item?.masked_identifier || item?.masked_card || item?.masked_account || item?.mobile_number || item?.last4 || '••••'),
    status: isDefault ? 'DEFAULT' : isActive ? 'ACTIVE' : String(item?.status || 'INACTIVE'),
    created_at: item?.created_at || new Date().toISOString(),
    updated_at: item?.updated_at,
    subscriptions_count: asNumber(item?.subscriptions_count),
  };
};

const normalizeUserDetail = (raw: any): AdminUserDetailResponse => {
  const user = raw?.overview || raw?.user || raw || {};
  const paymentMethods = Array.isArray(raw?.payment_methods) ? raw.payment_methods : [];

  const banks = paymentMethods
    .filter((pm: any) => String(pm.kind || pm.type || '').toLowerCase().includes('bank') && !String(pm.kind || pm.type || '').toLowerCase().includes('mobile'))
    .map((pm: any) => ({
      id: asNumber(pm.id),
      bank_name: pm.bank_name || pm.label || pm.detail || 'Bank Account',
      masked_account: pm.masked_account || pm.masked_identifier || pm.last4 || '••••',
    }));

  const cards = paymentMethods
    .filter((pm: any) => String(pm.kind || pm.type || '').toLowerCase().includes('card'))
    .map((pm: any) => ({
      id: asNumber(pm.id),
      card_title: pm.card_title || pm.label || pm.detail || 'Payment Card',
      masked_card: pm.masked_card || pm.masked_identifier || pm.last4 || '••••',
      type: pm.network || pm.kind || pm.type || 'Card',
    }));

  const mobiles = paymentMethods
    .filter((pm: any) => {
      const k = String(pm.kind || pm.type || '').toLowerCase();
      return k.includes('mobile') || k.includes('mfs');
    })
    .map((pm: any) => ({
      id: asNumber(pm.id),
      provider: pm.provider || pm.label || pm.detail || 'Mobile Banking',
      mobile_number: pm.mobile_number || pm.masked_identifier || pm.last4 || '••••',
    }));

  return {
    overview: {
      user_id: user.user_id || user.public_id || 'N/A',
      full_name: user.full_name || user.name || 'User Account',
      masked_email: raw?.overview?.masked_email || user.masked_email || user.email || 'N/A',
      masked_contact: raw?.overview?.masked_contact || user.masked_contact || user.contact_no || 'N/A',
      account_status: user.account_status || user.status || 'ACTIVE',
      role: user.role || 'USER',
      created_at: formatDateLike(user.created_at),
      last_login: formatDateLike(user.last_login_at || user.last_login),
      last_active: formatDateLike(user.last_seen_at || raw?.stats?.last_activity || user.last_active),
      email_verified: Boolean(user.email_verified),
    },
    subscriptions: unwrap<any>(raw?.subscriptions).map((s: any) => ({
      id: asNumber(s.id),
      name: s.name || 'Subscription',
      category: typeof s.category === 'object' ? s.category?.name : s.category || 'Uncategorized',
      plan_type: s.plan_type || s.plan || 'Standard',
      cost: asNumber(s.cost),
      currency: s.currency || 'BDT',
      billing_cycle: s.billing_cycle || 'Monthly',
      status: s.status || 'Active',
      next_billing_date: s.next_billing_date || 'N/A',
    })),
    wallet: {
      banks,
      cards,
      mobiles,
    },
    activity: unwrap<any>(raw?.recent_audit || raw?.activity).map((a: any) => ({
      event: a.action || a.event || 'Activity',
      timestamp: formatDateLike(a.timestamp || a.created_at),
      ip: a.ip || a.ip_address || 'N/A',
    })),
    security: unwrap<any>(raw?.security_events || raw?.security).map((e: any) => ({
      id: asNumber(e.id),
      event_type: e.event_type || e.type || 'Security Event',
      severity: e.severity || 'LOW',
      description: e.description || e.message || 'No description',
      timestamp: formatDateLike(e.timestamp || e.created_at),
    })),
    audit: unwrap<any>(raw?.recent_audit || raw?.audit).map((a: any) => ({
      id: asNumber(a.id),
      action: a.action || 'AUDIT_EVENT',
      resource_type: a.resource_type || a.resource || 'SYSTEM',
      timestamp: formatDateLike(a.timestamp || a.created_at),
      status: a.status || 'RECORDED',
    })),
  };
};

export const adminApi = {
  getMetrics: async () => {
    const res = await client.get<any>('/admin/dashboard/metrics');
    return { ...res, data: normalizeMetrics(res.data) };
  },

  getSecurityMetrics: async () => client.get<AdminSecurityMetrics>('/admin/security/metrics'),

  getCharts: async () => {
    const res = await client.get<any>('/admin/dashboard/charts');
    return { ...res, data: normalizeCharts(res.data) };
  },

  getUsers: async (params?: { search?: string; status?: string; page?: number }) => {
    const status = params?.status && !['ALL', 'VERIFIED', 'UNVERIFIED'].includes(params.status) ? params.status : undefined;
    const verified = params?.status === 'VERIFIED' ? true : params?.status === 'UNVERIFIED' ? false : undefined;
    const res = await client.get<any>('/admin/users', {
      params: { page_size: 200, ...params, status, verified, q: params?.search || undefined },
    });
    return { ...res, data: unwrap<any>(res.data).map(normalizeUser) };
  },

  updateUserStatus: async (userId: number, status: string, reason?: string) => {
    return client.post(`/admin/users/${userId}/action`, {
      action: normalizeAction(status),
      reason: reason || '',
      notify_user: true,
    });
  },

  getUserDetails: async (userId: number) => {
    const res = await client.get<any>(`/admin/users/${userId}`);
    return { ...res, data: normalizeUserDetail(res.data) };
  },

  getSubscriptions: async (params?: AdminSubscriptionFilterParams | Record<string, any>) => {
    const res = await client.get<any>('/admin/subscriptions', {
      params: { page_size: 200, ...params, q: (params as any)?.user || (params as any)?.service },
    });
    return { ...res, data: unwrap<AdminGlobalSubscriptionItem>(res.data) };
  },

  getWallet: async (params?: { search?: string; type?: string; user_id?: number }) => {
    const kind = params?.type && params.type !== 'ALL' ? params.type : undefined;
    const res = await client.get<any>('/admin/wallet', {
      // page_size is capped at le=200 by the backend PageParams; 300 returns 422.
      params: { page: 1, page_size: 200, q: params?.search || undefined, kind, user_id: params?.user_id },
    });
    return { ...res, data: unwrap<any>(res.data).map(normalizeWalletItem) };
  },

  getWalletSummary: async () => client.get<any>('/admin/wallet/summary'),

  getSecurityEvents: async () => {
    const res = await client.get<any>('/admin/security/events');
    return { ...res, data: unwrap<any>(res.data) };
  },

  getAuditLogs: async () => {
    const res = await client.get<any>('/admin/audit-logs');
    return { ...res, data: unwrap<any>(res.data) };
  },

  getSettings: async () => client.get('/admin/settings'),
  updateSettings: async (payload: any) => client.patch('/admin/settings', 'values' in payload ? payload : { values: payload }),
  getCategories: async () => client.get('/admin/categories'),
  createCategory: async (data: { name: string; description?: string; color?: string; icon?: string }) => client.post('/admin/categories', { ...data, color_hex: data.color }),
  updateCategory: async (id: number, data: { name?: string; description?: string; color?: string; icon?: string; is_active?: boolean }) => client.patch(`/admin/categories/${id}`, { ...data, color_hex: data.color }),
  deleteCategory: async (id: number) => client.delete(`/admin/categories/${id}`),
  getActivity: (limit = 20) => client.get<any[]>('/admin/dashboard/activity', { params: { limit } }),
  resolveSecurityEvent: (id: number, note?: string) => client.post(`/admin/security/events/${id}/resolve`, { note }),
  getBroadcasts: () => client.get('/admin/broadcasts'),
  createBroadcast: (data: any) => client.post('/admin/broadcasts', data),
  audienceCount: (audience: string) => client.get('/admin/broadcasts/audience-count', { params: { audience } }),
  deleteBroadcast: (id: number) => client.delete(`/admin/broadcasts/${id}`),
  resetSetting: (key: string) => client.post(`/admin/settings/reset/${encodeURIComponent(key)}`),
  testEmail: () => client.post('/admin/settings/test-email'),
  reorderCategories: (ids: number[]) => client.post('/admin/categories/reorder', ids),
  health: () => client.get('/admin/health'),
};

export default adminApi;