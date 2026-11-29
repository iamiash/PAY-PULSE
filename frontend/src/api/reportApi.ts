import client from './client';
import { AnalyticsResponse, ReportApiResponse } from '../types';

/**
 * The backend's real analytics payload is richer than the shape Analytics.tsx
 * was written against. Rather than delete UI features, this module keeps the
 * existing view-model (metrics / charts / smart_savings) and adapts the real
 * backend payload into it. The raw payload is carried through as `raw`.
 */

/** Map a UI range selector onto a backend `period` value. */
const normalizePeriod = (range: string): string => {
  // Older UI labels use spaces ("This Month") — coerce to backend keys.
  const value = String(range || '').toLowerCase().trim().replace(/\s+/g, '_');
  if (value === 'month' || value === 'this_month') return 'this_month';
  if (value === 'quarter' || value === 'last_3_months') return 'last_3_months';
  if (value === 'semester' || value === 'last_6_months') return 'last_6_months';
  if (value === 'year' || value === 'this_year') return 'this_year';
  if (value === 'last_month') return 'last_month';
  if (value === 'last_year') return 'last_12_months';
  if (value === 'last_12_months') return 'last_12_months';
  if (value === 'all' || value === 'all_time') return 'all_time';
  if (value === 'custom') return 'custom';
  return 'this_month';
};

/** Backend `REPORT_TYPES` are: summary | subscriptions | transactions | full. */
const normalizeReportType = (type: string): string => {
  const value = String(type || '').toLowerCase().trim();
  // Reports-page card names map onto the four backend report types.
  if (value === 'monthly spending') return 'transactions';
  if (value === 'subscription details') return 'subscriptions';
  if (value === 'custom report') return 'full';
  if (value === 'subscription summary') return 'summary';
  if (value === 'all_subscriptions' || value === 'subscriptions') return 'subscriptions';
  if (value === 'transactions' || value === 'payments' || value === 'payment_history') return 'transactions';
  if (value === 'full' || value === 'comprehensive' || value === 'detailed') return 'full';
  if (value === 'summary' || value === 'overview') return 'summary';
  return 'summary';
};

/* ------------------------------------------------------------------ types */

/** `GET /analytics` - verbatim backend contract. */
export interface BackendAnalytics {
  period: string;
  start: string;
  end: string;
  currency: string;
  kpis: {
    spent_in_period: number;
    spent_prev_period: number;
    delta_pct: number | null;
    monthly_commitment: number;
    yearly_projection: number;
    avg_per_subscription: number;
    active_count: number;
    trial_count: number;
    paused_count: number;
    lifetime_spend: number;
    price_increases_90d: number;
    daily_burn: number;
  };
  spending_trend: { month: string; label: string; amount: number }[];
  forecast: { month: string; label: string; amount: number }[];
  spending_by_category: {
    category: string;
    color: string;
    icon: string;
    amount: number;
    count: number;
    percentage: number;
  }[];
  by_cycle: { cycle: string; amount: number; count: number }[];
  by_payment_method: { label: string; amount: number; count: number; kind: string }[];
  highlights: {
    most_expensive: { id: number; name: string; monthly: number; category: string } | null;
    cheapest: { id: number; name: string; monthly: number } | null;
    longest_running: { id: number; name: string; since: string; months: number } | null;
    recent_price_increases: unknown[];
  };
  top_subscriptions: {
    id: number;
    name: string;
    logo_url: string | null;
    category: string;
    color: string;
    monthly: number;
    share_pct: number;
  }[];
}

/** `GET /analytics/smart-savings` - verbatim backend contract. */
export interface BackendSmartSavings {
  currency: string;
  monthly_spend: number;
  potential_monthly_saving: number;
  potential_yearly_saving: number;
  health_score: number;
  opportunities: {
    type: string;
    subscription_id: number;
    name: string;
    monthly_saving: number;
    yearly_saving: number;
    reason: string;
    action: string;
  }[];
}

/* --------------------------------------------------------------- adapters */

const num = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** The adapted view model, with the untouched backend payload carried along. */
export type AdaptedAnalytics = AnalyticsResponse & {
  raw: { analytics: BackendAnalytics; savings: BackendSmartSavings | null };
};

export function adaptAnalytics(
  raw: BackendAnalytics,
  savings: BackendSmartSavings | null
): AdaptedAnalytics {
  const kpis = raw?.kpis || ({} as BackendAnalytics['kpis']);
  const highlights = raw?.highlights || ({} as BackendAnalytics['highlights']);
  const trend = Array.isArray(raw?.spending_trend) ? raw.spending_trend : [];
  const categories = Array.isArray(raw?.spending_by_category) ? raw.spending_by_category : [];
  const cycles = Array.isArray(raw?.by_cycle) ? raw.by_cycle : [];
  const methods = Array.isArray(raw?.by_payment_method) ? raw.by_payment_method : [];
  const top = Array.isArray(raw?.top_subscriptions) ? raw.top_subscriptions : [];

  // Highest-cost subscription: prefer the backend highlight, fall back to top_subscriptions.
  const mostExpensive =
    highlights.most_expensive ||
    (top[0]
      ? { id: top[0].id, name: top[0].name, monthly: top[0].monthly, category: top[0].category }
      : null);

  // "Similar subscriptions" = the category with the most overlapping spend.
  const busiestCategory = categories[0];
  const similarItems = busiestCategory
    ? top
        .filter((t) => t.category === busiestCategory.category)
        .map((t) => t.name)
        .slice(0, 4)
    : [];

  // "High cost" = top 3 subscriptions by share of monthly spend.
  const highCost = top.slice(0, 3);
  const highCostPct = highCost.reduce((sum, t) => sum + num(t.share_pct), 0);

  // Upcoming 30 days: the first forecast bucket, else the monthly run-rate.
  const upcoming30 = num(raw?.forecast?.[0]?.amount, num(kpis.monthly_commitment));

  return {
    period: raw?.period || 'This Month',
    metrics: {
      total_spending: num(kpis.spent_in_period),
      average_monthly_spending: num(kpis.monthly_commitment),
      highest_subscription: {
        name: mostExpensive?.name || '—',
        cost: num(mostExpensive?.monthly),
        category: mostExpensive?.category || '—',
      },
      active_subscriptions_count: num(kpis.active_count),
      potential_savings: num(savings?.potential_monthly_saving),
    },
    charts: {
      spending_over_time: trend.map((p) => ({ month: p.label || p.month, amount: num(p.amount) })),
      spending_by_category: categories.map((c) => ({
        category: c.category,
        amount: num(c.amount),
        percentage: num(c.percentage),
      })),
      billing_cycle_distribution: cycles.map((c) => ({
        cycle: c.cycle,
        count: num(c.count ?? 0),
      })),
      payment_source_distribution: methods.map((m) => ({
        source: m.label,
        count: num(m.count),
      })),
    },
    smart_savings: {
      similar_subscriptions: {
        category: busiestCategory?.category || '—',
        items: similarItems.length > 0 ? similarItems : ['No overlapping subscriptions found'],
      },
      high_cost_subscriptions: {
        top_count: highCost.length,
        percentage_of_total: Math.round(highCostPct * 10) / 10,
        top_names: highCost.map((t) => t.name),
      },
      annual_billing_opportunity: {
        estimated_annual_savings: num(savings?.potential_yearly_saving),
      },
      upcoming_spending_30_days: upcoming30,
    },
    raw: { analytics: raw, savings: savings ?? null },
  };
}

/* -------------------------------------------------------------------- api */

const getAnalytics = async (range: string, start?: string, end?: string) => {
  const period = normalizePeriod(range);
  const params: Record<string, unknown> = { period };

  // Custom ranges additionally require both bounds.
  if (period === 'custom') {
    if (start) params.start = start;
    if (end) params.end = end;
  }

  // The two analytics endpoints are independent - fetch them together.
  const [analyticsRes, savingsRes] = await Promise.all([
    client.get<BackendAnalytics>('/analytics', { params }),
    client
      .get<BackendSmartSavings>('/analytics/smart-savings')
      // Smart savings is an enhancement, never a hard failure for the page.
      .catch(() => ({ data: null } as unknown as { data: BackendSmartSavings | null })),
  ]);

  return {
    ...analyticsRes,
    data: adaptAnalytics(analyticsRes.data, savingsRes?.data ?? null),
  } as unknown as ReportApiResponse;
};

const getSmartSavings = () => client.get<BackendSmartSavings>('/analytics/smart-savings');

const reportApi = {
  /** `GET /analytics` (+ `/analytics/smart-savings`) adapted for the Analytics page. */
  getAnalytics,

  /** Raw smart-savings payload (health score + saving opportunities). */
  getSmartSavings,

  /** `GET /analytics` untouched - use this when you want the native contract. */
  getRawAnalytics: (range?: string, start?: string, end?: string) =>
    client.get<BackendAnalytics>('/analytics', {
      params: { period: normalizePeriod(range || 'this_month'), start, end },
    }),

  /** `GET /reports/options` - report types, formats and period presets. */
  getReportOptions: () => client.get('/reports/options'),

  /** `GET /reports/preview` - JSON dataset behind the Reports page. */
  getReportPreview: (params?: {
    report_type?: string;
    period?: string;
    start?: string;
    end?: string;
    status?: string;
    category_id?: number;
    subscription_id?: number;
    payment_kind?: string;
    currency?: string;
  }) =>
    client.get('/reports/preview', {
      params: {
        report_type: normalizeReportType(params?.report_type || 'summary'),
        period: normalizePeriod(params?.period || 'this_month'),
        start: params?.start,
        end: params?.end,
        status: params?.status,
        category_id: params?.category_id,
        subscription_id: params?.subscription_id,
        payment_kind: params?.payment_kind,
        currency: params?.currency,
      },
    }),

  /** `GET /reports/download` - pdf | csv | xlsx | json. */
  downloadReport: (params?: {
    report_type?: string;
    format?: string;
    period?: string;
    start?: string;
    end?: string;
    status?: string;
    category_id?: number;
    subscription_id?: number;
    payment_kind?: string;
    currency?: string;
  }) =>
    client.get('/reports/download', {
      responseType: 'blob',
      params: {
        report_type: normalizeReportType(params?.report_type || 'summary'),
        format: params?.format || 'pdf',
        period: normalizePeriod(params?.period || 'this_month'),
        start: params?.start,
        end: params?.end,
        status: params?.status,
        category_id: params?.category_id,
        subscription_id: params?.subscription_id,
        payment_kind: params?.payment_kind,
        currency: params?.currency,
      },
    }),

  /** `GET /reports/pdf` - convenience alias for a PDF download. */
  downloadPdf: (params?: {
    report_type?: string;
    period?: string;
    date_range?: string;
    start?: string;
    end?: string;
    status?: string;
    category_id?: number;
    subscription_id?: number;
    payment_kind?: string;
    currency?: string;
  }) =>
    client.get('/reports/pdf', {
      responseType: 'blob',
      params: {
        report_type: normalizeReportType(params?.report_type || 'summary'),
        // Older modals pass `date_range`; treat it as a period alias.
        period: normalizePeriod(params?.date_range || params?.period || 'this_month'),
        start: params?.start,
        end: params?.end,
        status: params?.status,
        category_id: params?.category_id,
        subscription_id: params?.subscription_id,
        payment_kind: params?.payment_kind,
        currency: params?.currency,
      },
    }),

  /** `GET /reports/export/{fmt}` - fmt is pdf | csv | xlsx | json. */
  exportReport: (
    fmt: string,
    params?: {
      report_type?: string;
      period?: string;
      start?: string;
      end?: string;
      status?: string;
      category_id?: number;
    }
  ) =>
    client.get(`/reports/export/${encodeURIComponent(fmt || 'csv')}`, {
      responseType: 'blob',
      params: {
        report_type: normalizeReportType(params?.report_type || 'subscriptions'),
        period: normalizePeriod(params?.period || 'this_month'),
        start: params?.start,
        end: params?.end,
        status: params?.status,
        category_id: params?.category_id,
      },
    }),

  /** `GET /reports/calendar.ics` - renewal calendar feed (1-24 months). */
  downloadCalendar: (months = 12) =>
    client.get('/reports/calendar.ics', {
      responseType: 'blob',
      params: { months: Math.min(Math.max(Number(months) || 12, 1), 24) },
    }),

  // ------------------------------------------------ retained legacy aliases
  // Existing call sites may still use these names; keep them working.
  getReports: getAnalytics,
  getAnalyticsSummary: getAnalytics,
};

export { reportApi };
export { normalizePeriod, normalizeReportType };
export default reportApi;