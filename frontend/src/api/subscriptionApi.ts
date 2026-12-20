
import client from './client';
import { toBackendCycle } from '../utils/formatters';
import { Subscription } from '../types';

const unwrap = <T,>(payload: T[] | { items?: T[]; data?: T[]; results?: T[] }): T[] => {
  if (Array.isArray(payload)) return payload;
  return payload?.items || payload?.data || payload?.results || [];
};

const categoryCache: { id: number; name: string; slug?: string }[] = [];
const currencyCache: { code: string; name: string; symbol?: string }[] = [];

const loadCurrencies = async () => {
  if (currencyCache.length) return currencyCache;
  const res = await client.get<any>('/public/settings');
  const list = (res.data?.supported_currencies || []).filter((c: any) => c?.code);
  currencyCache.splice(0, currencyCache.length, ...list);
  if (!currencyCache.length) {
    // Fallback only if the public endpoint is unreachable.
    currencyCache.push(
      { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳' },
      { code: 'USD', name: 'US Dollar', symbol: '$' },
      { code: 'EUR', name: 'Euro', symbol: '€' },
      { code: 'GBP', name: 'British Pound', symbol: '£' },
    );
  }
  return currencyCache;
};

const normalizePaymentKind = (kind?: string) => {
  const value = String(kind || '').toLowerCase();
  if (value === 'mobile_banking' || value === 'mobile' || value === 'mfs') return 'mobile_banking';
  if (value === 'bank') return 'bank';
  return 'card';
};

const normalizeAccountType = (value?: string) => {
  const v = String(value || 'Personal').toLowerCase();
  if (v === 'official' || v === 'business' || v === 'work') return 'Business';
  if (v === 'shared' || v === 'family') return 'Family';
  return 'Personal';
};

const normalizeReminderDays = (value: any) => {
  if (Array.isArray(value)) return value.map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 99).join(',') || '7,3,1';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string' && /^\d{1,2}(,\d{1,2}){0,4}$/.test(value)) return value;
  return '7,3,1';
};

const mapSubscription = (raw: any): Subscription => {
  const paymentKind = normalizePaymentKind(raw?.payment_type || raw?.payment_method?.kind);
  return {
    ...raw,
    category: typeof raw?.category === 'object' ? raw.category?.name : raw?.category,
    trial_period: raw?.trial_period ?? raw?.is_trial ?? false,
    reminder_days: typeof raw?.reminder_days === 'string' ? Number(String(raw.reminder_days).split(',')[0]) || 0 : raw?.reminder_days,
    payment_type: paymentKind,
    card_id: raw?.card_id ?? (paymentKind === 'card' ? raw?.payment_method?.id : undefined),
    bank_id: raw?.bank_id ?? (paymentKind === 'bank' ? raw?.payment_method?.id : undefined),
    mobile_id: raw?.mobile_id ?? (paymentKind === 'mobile_banking' ? raw?.payment_method?.id : undefined),
    card: raw?.card || (paymentKind === 'card' && raw?.payment_method ? {
      id: raw.payment_method.id,
      card_title: raw.payment_method.label,
      card_type: raw.payment_method.network || raw.payment_method.provider || 'Card',
      card_category: raw.payment_method.card_category || 'Credit',
      masked_card_number: raw.payment_method.masked_identifier,
      expiry_date: raw.payment_method.expiry || '',
    } : undefined),
    bank: raw?.bank || (paymentKind === 'bank' && raw?.payment_method ? {
      id: raw.payment_method.id,
      bank_name: raw.payment_method.bank_name || raw.payment_method.label,
      masked_account_number: raw.payment_method.masked_identifier,
      branch_name: raw.payment_method.branch_name || '',
      routing_number: raw.payment_method.masked_routing || '',
    } : undefined),
    mobile: raw?.mobile || (paymentKind === 'mobile_banking' && raw?.payment_method ? {
      id: raw.payment_method.id,
      provider: raw.payment_method.provider || raw.payment_method.label,
      mobile_number: raw.payment_method.masked_identifier,
    } : undefined),
  };
};

const loadCategories = async () => {
  if (categoryCache.length) return categoryCache;
  const res = await client.get<any>('/subscriptions/categories');
  const list = unwrap<any>(res.data);
  categoryCache.splice(0, categoryCache.length, ...list.map((c) => ({ id: Number(c.id), name: c.name, slug: c.slug })));
  return categoryCache;
};

const resolveCategoryId = async (category: any): Promise<number | undefined> => {
  if (typeof category === 'number') return category;
  if (!category) return undefined;
  const cats = await loadCategories().catch(() => []);
  const requested = String(category).toLowerCase();
  const found = cats.find((c) => String(c.name).toLowerCase() === requested || String(c.slug || '').toLowerCase() === requested);
  if (found?.id) return found.id;

  // Backend usually seeds common categories. If an old preserved frontend category label
  // does not exist, pick the first available category instead of sending undefined.
  return cats[0]?.id;
};

const toBackendPayload = async (data: Partial<Subscription>) => {
  const category_id = (data as any).category_id ?? await resolveCategoryId(data.category);
  const payment_method_id = (data as any).payment_method_id ?? data.card_id ?? data.bank_id ?? data.mobile_id ?? null;
  const today = new Date().toISOString().slice(0, 10);

  const payload: any = {
    name: data.name?.trim(),
    provider: data.provider?.trim() || data.name?.trim() || undefined,
    logo_url: data.logo_url?.trim() || undefined,
    website: data.website?.trim() || undefined,
    category_id,
    account_type: normalizeAccountType(data.account_type),
    associated_email: data.associated_email?.trim() || undefined,
    username: data.username?.trim() || undefined,
    associated_contact: data.associated_contact?.trim() || undefined,
    account_reference: data.account_reference?.trim() || undefined,
    notes: data.notes?.trim() || undefined,
    plan_type: data.plan_type?.trim() || 'Standard',
    cost: Number(data.cost || 0),
    currency: String(data.currency || 'BDT').toUpperCase(),
    billing_cycle: toBackendCycle(data.billing_cycle || 'Monthly'),
    purchased_date: data.purchased_date || today,
    next_billing_date: data.next_billing_date || data.purchased_date || today,
    is_trial: data.trial_period ?? false,
    auto_renewal: data.auto_renewal ?? true,
    reminder_enabled: data.reminder_enabled ?? true,
    reminder_days: normalizeReminderDays(data.reminder_days),
    payment_method_id,
    status: data.status || undefined,
  };

  Object.keys(payload).forEach((k) => (payload[k] === undefined || payload[k] === '') && delete payload[k]);
  return payload;
};

const toUpdatePayload = async (data: Partial<Subscription>) => {
  // PATCH carries only the fields the caller actually supplied — never
  // create-time defaults (today's dates, cost 0, first category), so a
  // status-only update cannot silently reset billing or pricing fields.
  const payload: any = {};
  const put = (key: string, value: unknown) => {
    if (value !== undefined) payload[key] = value;
  };
  if (data.name !== undefined) put('name', data.name.trim());
  put('provider', data.provider?.trim() || undefined);
  put('logo_url', data.logo_url?.trim() || undefined);
  put('website', data.website?.trim() || undefined);
  if (data.category !== undefined || (data as any).category_id !== undefined) {
    const category_id = (data as any).category_id ?? await resolveCategoryId(data.category);
    if (category_id != null) payload.category_id = category_id;
  }
  put('account_type', data.account_type !== undefined ? normalizeAccountType(data.account_type) : undefined);
  put('associated_email', data.associated_email?.trim() || undefined);
  put('username', data.username?.trim() || undefined);
  put('associated_contact', data.associated_contact?.trim() || undefined);
  put('account_reference', data.account_reference?.trim() || undefined);
  put('notes', data.notes?.trim() || undefined);
  put('plan_type', data.plan_type?.trim() || undefined);
  put('cost', data.cost !== undefined ? Number(data.cost) : undefined);
  put('currency', data.currency !== undefined ? String(data.currency).toUpperCase() : undefined);
  put('billing_cycle', data.billing_cycle !== undefined ? toBackendCycle(data.billing_cycle) : undefined);
  put('purchased_date', data.purchased_date || undefined);
  put('next_billing_date', data.next_billing_date || undefined);
  put('is_trial', data.trial_period !== undefined ? data.trial_period : undefined);
  put('auto_renewal', data.auto_renewal);
  put('reminder_enabled', data.reminder_enabled);
  put('reminder_days', data.reminder_days !== undefined ? normalizeReminderDays(data.reminder_days) : undefined);
  if ('payment_method_id' in data || 'card_id' in data || 'bank_id' in data || 'mobile_id' in data) {
    payload.payment_method_id = (data as any).payment_method_id ?? data.card_id ?? data.bank_id ?? data.mobile_id ?? null;
  }
  put('status', data.status || undefined);
  Object.keys(payload).forEach((k) => (payload[k] === undefined || payload[k] === '') && delete payload[k]);
  return payload;
};

const getSubscriptions = async (params?: any): Promise<{ data: Subscription[] }> => {
  const res = await client.get<any[] | { items?: any[] }>('/subscriptions', { params });
  return { ...res, data: unwrap(res.data).map(mapSubscription) };
};

const getSubscription = async (id: number): Promise<{ data: Subscription }> => {
  const res = await client.get<any>(`/subscriptions/${id}`);
  return { ...res, data: mapSubscription(res.data) };
};

const createSubscription = async (data: Partial<Subscription>): Promise<{ data: Subscription }> => {
  const payload = await toBackendPayload(data);
  const res = await client.post<any>('/subscriptions', payload);
  return { ...res, data: mapSubscription(res.data) };
};

const updateSubscription = async (id: number, data: Partial<Subscription>): Promise<{ data: Subscription }> => {
  const res = await client.patch<any>(`/subscriptions/${id}`, await toUpdatePayload(data));
  return { ...res, data: mapSubscription(res.data) };
};

const deleteSubscription = async (id: number): Promise<{ success: boolean; message?: string }> => {
  const res = await client.delete(`/subscriptions/${id}`);
  return { success: true, message: (res.data as any)?.message };
};

const search = async (query: string): Promise<{ data: Subscription[] }> => {
  const res = await client.get<any>('/subscriptions/search', { params: { q: query } });
  return { ...res, data: unwrap<any>(res.data).map(mapSubscription) };
};

export const subscriptionApi = {
  categories: loadCategories,
  currencies: loadCurrencies,
  getSubscriptions,
  getSubscription,
  get: getSubscription,
  createSubscription,
  updateSubscription,
  deleteSubscription,
  list: getSubscriptions,
  getAll: getSubscriptions,
  create: createSubscription,
  update: updateSubscription,
  delete: deleteSubscription,
  search,
  stats: () => client.get('/subscriptions/stats'),
  calendar: (month?: string) => client.get('/subscriptions/calendar', { params: { month } }),
  upcoming: (days = 30) => client.get('/subscriptions/upcoming', { params: { days } }),
  pause: (id: number) => client.post(`/subscriptions/${id}/pause`),
  resume: (id: number) => client.post(`/subscriptions/${id}/resume`),
  cancel: (id: number) => client.post(`/subscriptions/${id}/cancel`),
  renew: (id: number, data?: any) => client.post(`/subscriptions/${id}/renew`, data || {}),
  // Analytics surface is /analytics; report surface is /reports/*.
  getAnalyticsSummary: (period?: string, start?: string, end?: string) =>
    client.get('/analytics', { params: { period: period || 'this_month', start, end } }),
  getReports: () => client.get('/reports/options'),
};

export default subscriptionApi;