import client from './client';
import { toBackendCycle } from '../utils/formatters';
import { Subscription } from '../types';

type ApiRecord = Record<string, unknown>;
type SubscriptionMutation = Partial<Subscription> & {
  category_id?: number;
  payment_method_id?: number | null;
};
type CurrencyOption = { code: string; name: string; symbol?: string };
type CategoryOption = { id: number; name: string; slug?: string };

const asRecord = (value: unknown): ApiRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as ApiRecord)
    : {};

const asRecords = (value: unknown): ApiRecord[] =>
  Array.isArray(value) ? value.map(asRecord) : [];

const unwrap = (payload: unknown): ApiRecord[] => {
  if (Array.isArray(payload)) return asRecords(payload);
  const record = asRecord(payload);
  return asRecords(record.items ?? record.data ?? record.results);
};

const categoryCache: CategoryOption[] = [];
const currencyCache: CurrencyOption[] = [];

const loadCurrencies = async (): Promise<CurrencyOption[]> => {
  if (currencyCache.length) return currencyCache;
  const res = await client.get<unknown>('/public/settings');
  const settings = asRecord(res.data);
  const list = asRecords(settings.supported_currencies)
    .filter((currency) => typeof currency.code === 'string' && Boolean(currency.code))
    .map((currency) => ({
      code: String(currency.code),
      name: typeof currency.name === 'string' ? currency.name : String(currency.code),
      symbol: typeof currency.symbol === 'string' ? currency.symbol : undefined,
    }));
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

const normalizePaymentKind = (kind?: string): string => {
  const value = String(kind || '').toLowerCase();
  if (value === 'mobile_banking' || value === 'mobile' || value === 'mfs') return 'mobile_banking';
  if (value === 'bank') return 'bank';
  return 'card';
};

const normalizeAccountType = (value?: string): string => {
  const normalized = String(value || 'Personal').toLowerCase();
  if (normalized === 'official' || normalized === 'business' || normalized === 'work') return 'Business';
  if (normalized === 'shared' || normalized === 'family') return 'Family';
  return 'Personal';
};

const normalizeReminderDays = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.map(Number).filter((days) => Number.isFinite(days) && days >= 0 && days <= 99).join(',') || '7,3,1';
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string' && /^\d{1,2}(,\d{1,2}){0,4}$/.test(value)) return value;
  return '7,3,1';
};

const mapSubscription = (rawValue: unknown): Subscription => {
  const raw = asRecord(rawValue);
  const paymentMethod = asRecord(raw.payment_method);
  const paymentKind = normalizePaymentKind(
    typeof raw.payment_type === 'string'
      ? raw.payment_type
      : typeof paymentMethod.kind === 'string'
        ? paymentMethod.kind
        : undefined,
  );
  const mapped = {
    ...raw,
    category: typeof raw.category === 'object' && raw.category !== null
      ? String(asRecord(raw.category).name ?? '')
      : String(raw.category ?? ''),
    trial_period: raw.trial_period ?? raw.is_trial ?? false,
    reminder_days: typeof raw.reminder_days === 'string'
      ? Number(raw.reminder_days.split(',')[0]) || 0
      : raw.reminder_days,
    payment_type: paymentKind,
    card_id: raw.card_id ?? (paymentKind === 'card' ? paymentMethod.id : undefined),
    bank_id: raw.bank_id ?? (paymentKind === 'bank' ? paymentMethod.id : undefined),
    mobile_id: raw.mobile_id ?? (paymentKind === 'mobile_banking' ? paymentMethod.id : undefined),
    card: raw.card || (paymentKind === 'card' && raw.payment_method ? {
      id: paymentMethod.id,
      card_title: paymentMethod.label,
      card_type: paymentMethod.network || paymentMethod.provider || 'Card',
      card_category: paymentMethod.card_category || 'Credit',
      masked_card_number: paymentMethod.masked_identifier,
      expiry_date: paymentMethod.expiry || '',
    } : undefined),
    bank: raw.bank || (paymentKind === 'bank' && raw.payment_method ? {
      id: paymentMethod.id,
      bank_name: paymentMethod.bank_name || paymentMethod.label,
      masked_account_number: paymentMethod.masked_identifier,
      branch_name: paymentMethod.branch_name || '',
      routing_number: paymentMethod.masked_routing || '',
    } : undefined),
    mobile: raw.mobile || (paymentKind === 'mobile_banking' && raw.payment_method ? {
      id: paymentMethod.id,
      provider: paymentMethod.provider || paymentMethod.label,
      mobile_number: paymentMethod.masked_identifier,
    } : undefined),
  };
  return mapped as unknown as Subscription;
};

const loadCategories = async (): Promise<CategoryOption[]> => {
  if (categoryCache.length) return categoryCache;
  const res = await client.get<unknown>('/subscriptions/categories');
  const list = unwrap(res.data).map((category) => ({
    id: Number(category.id),
    name: typeof category.name === 'string' ? category.name : '',
    slug: typeof category.slug === 'string' ? category.slug : undefined,
  }));
  categoryCache.splice(0, categoryCache.length, ...list);
  return categoryCache;
};

const resolveCategoryId = async (category: unknown): Promise<number | undefined> => {
  if (typeof category === 'number') return category;
  if (!category) return undefined;
  const categories = await loadCategories().catch(() => []);
  const requested = String(category).toLowerCase();
  const found = categories.find((item) => item.name.toLowerCase() === requested || (item.slug || '').toLowerCase() === requested);
  if (found?.id) return found.id;

  // Backend usually seeds common categories. If an old preserved frontend category label
  // does not exist, pick the first available category instead of sending undefined.
  return categories[0]?.id;
};

const toBackendPayload = async (data: Partial<Subscription>) => {
  const mutation = data as SubscriptionMutation;
  const category_id = mutation.category_id ?? await resolveCategoryId(data.category);
  const payment_method_id = mutation.payment_method_id ?? data.card_id ?? data.bank_id ?? data.mobile_id ?? null;
  const today = new Date().toISOString().slice(0, 10);

  const payload: ApiRecord = {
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

  Object.keys(payload).forEach((key) => (payload[key] === undefined || payload[key] === '') && delete payload[key]);
  return payload;
};

const toUpdatePayload = async (data: Partial<Subscription>) => {
  // PATCH carries only the fields the caller actually supplied — never
  // create-time defaults (today's dates, cost 0, first category), so a
  // status-only update cannot silently reset billing or pricing fields.
  const mutation = data as SubscriptionMutation;
  const payload: ApiRecord = {};
  const put = (key: string, value: unknown) => {
    if (value !== undefined) payload[key] = value;
  };
  if (data.name !== undefined) put('name', data.name.trim());
  put('provider', data.provider?.trim() || undefined);
  put('logo_url', data.logo_url?.trim() || undefined);
  put('website', data.website?.trim() || undefined);
  if (data.category !== undefined || mutation.category_id !== undefined) {
    const category_id = mutation.category_id ?? await resolveCategoryId(data.category);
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
  if ('payment_method_id' in mutation || 'card_id' in data || 'bank_id' in data || 'mobile_id' in data) {
    payload.payment_method_id = mutation.payment_method_id ?? data.card_id ?? data.bank_id ?? data.mobile_id ?? null;
  }
  put('status', data.status || undefined);
  Object.keys(payload).forEach((key) => (payload[key] === undefined || payload[key] === '') && delete payload[key]);
  return payload;
};

const getSubscriptions = async (params?: Record<string, unknown>): Promise<{ data: Subscription[] }> => {
  const res = await client.get<unknown>('/subscriptions', { params });
  return { ...res, data: unwrap(res.data).map(mapSubscription) };
};

const getSubscription = async (id: number): Promise<{ data: Subscription }> => {
  const res = await client.get<unknown>(`/subscriptions/${id}`);
  return { ...res, data: mapSubscription(res.data) };
};

const createSubscription = async (data: Partial<Subscription>): Promise<{ data: Subscription }> => {
  const payload = await toBackendPayload(data);
  const res = await client.post<unknown>('/subscriptions', payload);
  return { ...res, data: mapSubscription(res.data) };
};

const updateSubscription = async (id: number, data: Partial<Subscription>): Promise<{ data: Subscription }> => {
  const res = await client.patch<unknown>(`/subscriptions/${id}`, await toUpdatePayload(data));
  return { ...res, data: mapSubscription(res.data) };
};

const deleteSubscription = async (id: number): Promise<{ success: boolean; message?: string }> => {
  const res = await client.delete<unknown>(`/subscriptions/${id}`);
  const response = asRecord(res.data);
  return { success: true, message: typeof response.message === 'string' ? response.message : undefined };
};

const search = async (query: string): Promise<{ data: Subscription[] }> => {
  const res = await client.get<unknown>('/subscriptions/search', { params: { q: query } });
  return { ...res, data: unwrap(res.data).map(mapSubscription) };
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
};

export default subscriptionApi;
