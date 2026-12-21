import { api } from './client';
import { WalletBank, WalletCard, WalletMobile } from '../types';

/**
 * PAY-PULSE wallet API adapter.
 *
 * This file intentionally normalizes both the preserved old frontend shape and the
 * FastAPI backend v2 shape so old pages/components keep working without losing
 * backend-synchronized fields.
 */

type ApiRecord = Record<string, unknown>;

const asRecord = (value: unknown): ApiRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as ApiRecord) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

type WalletBankCreatePayload = {
  bank_name: string;
  account_number: string;
  branch_name?: string;
  routing_number?: string;
  account_holder?: string;
  is_default?: boolean;
  is_primary?: boolean;
  color_hex?: string;
};

type WalletBankUpdatePayload = Partial<WalletBank> & {
  label?: string;
  bank_name?: string;
  branch_name?: string;
  routing_number?: string;
  account_holder?: string;
  is_default?: boolean;
  is_primary?: boolean;
  color_hex?: string;
};

type WalletCardCreatePayload = {
  card_title: string;
  card_type: string;
  card_category: string;
  card_number: string;
  cvc?: string;
  expiry_date: string;
  card_holder?: string;
  issuer_bank?: string;
  is_default?: boolean;
  is_primary?: boolean;
  color_hex?: string;
};

type WalletCardUpdatePayload = Partial<WalletCard> & {
  label?: string;
  network?: string;
  card_type?: string;
  card_title?: string;
  card_category?: string;
  expiry?: string;
  expiry_date?: string;
  card_holder?: string;
  issuer_bank?: string;
  is_default?: boolean;
  is_primary?: boolean;
  color_hex?: string;
};

type WalletMobileCreatePayload = {
  provider: string;
  mobile_number: string;
  label?: string;
  account_type?: 'Personal' | 'Merchant' | 'Agent' | string;
  is_default?: boolean;
  is_primary?: boolean;
  color_hex?: string;
};

type WalletMobileUpdatePayload = Partial<WalletMobile> & {
  label?: string;
  provider?: string;
  mobile_number?: string;
  account_type?: 'Personal' | 'Merchant' | 'Agent' | string;
  is_default?: boolean;
  is_primary?: boolean;
  color_hex?: string;
};

const unwrapList = (value: unknown): ApiRecord[] => {
  if (Array.isArray(value)) return value.map(asRecord);
  const response = asRecord(value);
  const list = response.items ?? response.data ?? response.results;
  return Array.isArray(list) ? list.map(asRecord) : [];
};

const normalizeNetwork = (network?: string) => {
  const value = String(network || 'Visa').trim();
  const lower = value.toLowerCase();

  if (lower === 'american express' || lower === 'amex') return 'Amex';
  if (lower === 'master card' || lower === 'mastercard') return 'Mastercard';
  if (lower === 'union pay' || lower === 'unionpay') return 'UnionPay';
  if (lower === 'nexus') return 'Nexus';
  if (lower === 'discover') return 'Discover';
  if (lower === 'jcb') return 'JCB';

  return 'Visa';
};

const normalizeProvider = (provider?: string) => {
  const value = String(provider || 'bkash').trim().toLowerCase();
  if (value === 'b-kash' || value === 'bikash') return 'bkash';
  if (value === 'nagad') return 'nagad';
  if (value === 'rocket' || value === 'dbbl rocket') return 'rocket';
  if (value === 'upay' || value === 'u-pay') return 'upay';
  return value || 'bkash';
};

const normalizeExpiry = (expiry?: string) => {
  const value = String(expiry || '').trim().replace(/\s+/g, '');
  const match = value.match(/^(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!match) return value;

  const month = String(Number(match[1])).padStart(2, '0');
  const rawYear = Number(match[2]);
  const year = String(rawYear > 99 ? rawYear % 100 : rawYear).padStart(2, '0');
  return `${month}/${year}`;
};

const mapBank = (bankValue: unknown): WalletBank => {
  const b = asRecord(bankValue);
  return {
    ...b,
    id: Number(b.id ?? b.wallet_id ?? 0),
    bank_name: asString(b.bank_name ?? b.label ?? b.name, 'Bank Account'),
    masked_account_number: asString(b.masked_account_number ?? b.masked_identifier ?? b.masked_account),
    branch_name: asString(b.branch_name ?? b.branch),
    routing_number: asString(b.routing_number ?? b.masked_routing ?? b.routing),
    is_primary: Boolean(b.is_primary ?? b.is_default ?? false),
  } as WalletBank;
};

const mapCard = (cardValue: unknown): WalletCard => {
  const c = asRecord(cardValue);
  return {
    ...c,
    id: Number(c.id ?? c.wallet_id ?? 0),
    card_title: asString(c.card_title ?? c.label ?? c.name, 'Payment Card'),
    card_type: normalizeNetwork(asString(c.card_type ?? c.network)),
    card_category: asString(c.card_category ?? c.category, 'Credit'),
    masked_card_number: asString(c.masked_card_number ?? c.masked_identifier ?? c.masked_card),
    expiry_date: asString(c.expiry_date ?? c.expiry),
    is_default: Boolean(c.is_default ?? c.is_primary ?? false),
    is_primary: Boolean(c.is_primary ?? c.is_default ?? false),
  } as WalletCard;
};

const mapMobile = (mobileValue: unknown): WalletMobile => {
  const m = asRecord(mobileValue);
  return {
    ...m,
    id: Number(m.id ?? m.wallet_id ?? 0),
    provider: normalizeProvider(asString(m.provider ?? m.label)),
    mobile_number: asString(m.mobile_number ?? m.masked_identifier ?? m.masked_mobile),
    is_primary: Boolean(m.is_primary ?? m.is_default ?? false),
  } as WalletMobile;
};

export const walletApi = {
  getBanks: async () => {
    const response = await api.get<unknown>('/wallet/banks');
    return {
      ...response,
      data: unwrapList(response.data).map(mapBank),
    };
  },

  addBank: async (data: WalletBankCreatePayload) => {
    const payload = {
      label: data.bank_name?.trim() || 'Bank Account',
      bank_name: data.bank_name?.trim() || undefined,
      branch_name: data.branch_name?.trim() || undefined,
      account_holder: data.account_holder?.trim() || undefined,
      account_number: String(data.account_number || '').replace(/\D/g, ''),
      routing_number: data.routing_number ? String(data.routing_number).replace(/\D/g, '') : undefined,
      is_default: Boolean(data.is_default ?? data.is_primary ?? false),
      color_hex: data.color_hex || '#14B8A6',
    };

    const response = await api.post<unknown>('/wallet/banks', payload);
    return {
      ...response,
      data: mapBank(response.data),
    };
  },

  updateBank: async (id: number, data: WalletBankUpdatePayload) => {
    const payload = {
      label: data.bank_name?.trim() || data.label,
      bank_name: data.bank_name?.trim() || undefined,
      branch_name: data.branch_name?.trim() || undefined,
      routing_number: data.routing_number ? String(data.routing_number).replace(/\D/g, '') : undefined,
      account_holder: data.account_holder?.trim() || undefined,
      is_default: Boolean(data.is_default ?? data.is_primary ?? false),
      color_hex: data.color_hex,
    };

    const response = await api.patch<unknown>(`/wallet/banks/${id}`, payload);
    return {
      ...response,
      data: mapBank(response.data),
    };
  },

  deleteBank: async (id: number) => {
    return api.delete<{ message: string }>(`/wallet/banks/${id}`);
  },

  getCards: async () => {
    const response = await api.get<unknown>('/wallet/cards');
    return {
      ...response,
      data: unwrapList(response.data).map(mapCard),
    };
  },

  addCard: async (data: WalletCardCreatePayload) => {
    const payload = {
      label: data.card_title?.trim() || 'Payment Card',
      network: normalizeNetwork(data.card_type),
      card_category: data.card_category || 'Credit',
      issuer_bank: data.issuer_bank?.trim() || undefined,
      card_holder: data.card_holder?.trim() || undefined,
      card_number: String(data.card_number || '').replace(/\D/g, ''),
      cvc: data.cvc ? String(data.cvc).replace(/\D/g, '') : undefined,
      expiry: normalizeExpiry(data.expiry_date),
      is_default: Boolean(data.is_default ?? data.is_primary ?? false),
      color_hex: data.color_hex || undefined,
    };

    const response = await api.post<unknown>('/wallet/cards', payload);
    return {
      ...response,
      data: mapCard(response.data),
    };
  },

  updateCard: async (id: number, data: WalletCardUpdatePayload) => {
    const payload = {
      label: data.card_title?.trim() || data.label,
      network: normalizeNetwork(data.card_type || data.network),
      card_category: data.card_category,
      issuer_bank: data.issuer_bank?.trim() || undefined,
      card_holder: data.card_holder?.trim() || undefined,
      expiry: normalizeExpiry(data.expiry_date || data.expiry),
      is_default: Boolean(data.is_default ?? data.is_primary ?? false),
      color_hex: data.color_hex,
    };

    const response = await api.patch<unknown>(`/wallet/cards/${id}`, payload);
    return {
      ...response,
      data: mapCard(response.data),
    };
  },

  deleteCard: async (id: number) => {
    return api.delete<{ message: string }>(`/wallet/cards/${id}`);
  },

  getMobile: async () => {
    const response = await api.get<unknown>('/wallet/mobile');
    return {
      ...response,
      data: unwrapList(response.data).map(mapMobile),
    };
  },

  addMobile: async (data: WalletMobileCreatePayload) => {
    const provider = normalizeProvider(data.provider);
    const payload = {
      label: data.label?.trim() || `${provider.charAt(0).toUpperCase()}${provider.slice(1)} Wallet`,
      provider,
      account_type: data.account_type || 'Personal',
      mobile_number: String(data.mobile_number || '').trim(),
      is_default: Boolean(data.is_default ?? data.is_primary ?? false),
      color_hex: data.color_hex || undefined,
    };

    const response = await api.post<unknown>('/wallet/mobile', payload);
    return {
      ...response,
      data: mapMobile(response.data),
    };
  },

  updateMobile: async (id: number, data: WalletMobileUpdatePayload) => {
    const payload = {
      ...data,
      label: data.label,
      provider: data.provider ? normalizeProvider(data.provider) : undefined,
      mobile_number: data.mobile_number,
      account_type: data.account_type,
      is_default: Boolean(data.is_default ?? data.is_primary ?? false),
      color_hex: data.color_hex,
    };

    const response = await api.patch<unknown>(`/wallet/mobile/${id}`, payload);
    return {
      ...response,
      data: mapMobile(response.data),
    };
  },

  deleteMobile: async (id: number) => {
    return api.delete<{ message: string }>(`/wallet/mobile/${id}`);
  },

};

export default walletApi;