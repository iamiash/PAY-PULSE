import { Subscription } from '../types';

export interface HistoryBar {
  month: string;
  cost: number;
  pct: number;
}

/**
 * Last six calendar months of cost for a subscription, derived only from
 * real fields: months before the purchase date carry no cost, months from
 * the purchase date onward carry the current cost. Heights are scaled
 * against the tallest bar so the chart reflects actual magnitudes.
 */
export const subscriptionHistory = (sub: Subscription): HistoryBar[] => {
  const now = new Date();
  const purchased = sub.purchased_date ? new Date(sub.purchased_date) : null;
  const bars = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    const active =
      !purchased ||
      d >= new Date(purchased.getFullYear(), purchased.getMonth(), 1);
    return {
      month: d.toLocaleString('en-US', { month: 'short' }),
      cost: active ? Number(sub.cost) || 0 : 0,
    };
  });
  const max = Math.max(...bars.map((b) => b.cost), 1);
  return bars.map((b) => ({
    ...b,
    pct: b.cost > 0 ? Math.max(8, Math.round((b.cost / max) * 100)) : 0,
  }));
};
