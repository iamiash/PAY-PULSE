import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { subscriptionApi } from '../api/subscriptionApi';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import { Subscription } from '../types';
import { AddSubscriptionModal } from '../components/modals/AddSubscriptionModal';
import { SubscriptionDetailModal } from '../components/subscriptions/SubscriptionDetailModal';
import { EditSubscriptionModal } from '../components/modals/EditSubscriptionModal';
import { formatCurrency } from '../utils/formatters';
import {
  CreditCard, Calendar, CheckCircle2, TrendingUp, Sparkles,
  ArrowRight, Eye, Edit3, Plus, DollarSign, X, Filter, AlertTriangle
} from 'lucide-react';

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-success-soft text-success border-success-border',
  trial: 'bg-info-soft text-info border-info-border',
  expired: 'bg-danger-soft text-danger border-danger-border',
  cancelled: 'bg-danger-soft text-danger border-danger-border',
  inactive: 'bg-danger-soft text-danger border-danger-border',
};

/** Normalize a subscription's cost to a monthly figure by billing cycle. */
const toMonthly = (s: Subscription): number => {
  const cost = Number(s.cost) || 0;
  switch ((s.billing_cycle || 'Monthly').toLowerCase()) {
    case 'yearly': return cost / 12;
    case 'quarterly': return cost / 3;
    case 'half-yearly': return cost / 6;
    case 'weekly': return cost * 4.33;
    default: return cost;
  }
};

/** Normalize a subscription's cost to an annual figure by billing cycle. */
const toYearly = (s: Subscription): number => {
  const cost = Number(s.cost) || 0;
  switch ((s.billing_cycle || 'Monthly').toLowerCase()) {
    case 'yearly': return cost;
    case 'quarterly': return cost * 4;
    case 'half-yearly': return cost * 2;
    case 'weekly': return cost * 52;
    default: return cost * 12;
  }
};

type ActivityTone = 'success' | 'info' | 'warning';
type Activity = { id: string; message: string; meta: string; tone: ActivityTone };

export const Dashboard: React.FC<{ selectedSearchSub?: Subscription | null }> = ({ selectedSearchSub }) => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [allSubscriptions, setAllSubscriptions] = useState<Subscription[]>([]);
  const [selectedSub, setSelectedSub] = useState<Subscription | null>(null);
  const [editingSub, setEditingSub] = useState<Subscription | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

  const [activeModal, setActiveModal] = useState<'monthly' | 'yearly' | 'active' | 'upcoming' | 'savings' | null>(null);

  const [graphPeriod, setGraphPeriod] = useState<'Monthly' | 'Yearly'>('Monthly');
  const [activeFilterCategory, setActiveFilterCategory] = useState<string>('All');

  const fetchSubscriptions = async () => {
    try {
      const res = await subscriptionApi.list();
      setAllSubscriptions(res.data);
    } catch (err) {
      console.error('Failed to load dashboard subscriptions', err);
    }
  };

  useEffect(() => {
    fetchSubscriptions();
  }, []);
  useRealtimeRefresh(fetchSubscriptions, /subscription|wallet/i);

  useEffect(() => {
    if (selectedSearchSub) {
      setSelectedSub(selectedSearchSub);
    }
  }, [selectedSearchSub]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    const firstName = user?.full_name ? user.full_name.split(' ')[0] : 'User';
    if (hour < 12) return `Good morning, ${firstName}`;
    if (hour < 18) return `Good afternoon, ${firstName}`;
    return `Good evening, ${firstName}`;
  };

  const activeSubs = allSubscriptions.filter((s) => (s.status || '').toLowerCase() === 'active');
  const activeCount = activeSubs.length;

  const currentMonthSpend = activeSubs.reduce((acc, s) => acc + toMonthly(s), 0);
  const yearlySpend = activeSubs.reduce((acc, s) => acc + toYearly(s), 0);

  const upcomingSubs = activeSubs.filter((s) => s.next_billing_date);
  const upcomingCount = upcomingSubs.length;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const renewalLabel = (dateStr: string): string => {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    const days = Math.round((d.getTime() - todayStart.getTime()) / 86400000);
    if (days < 0) return `Overdue — was ${dateStr}`;
    if (days === 0) return 'Renews today';
    if (days === 1) return 'Renews tomorrow';
    return `Renews in ${days} days`;
  };

  // Real duplicate detection: same service name, active more than once.
  const duplicateGroups: Subscription[][] = (() => {
    const byName = new Map<string, Subscription[]>();
    activeSubs.forEach((s) => {
      const key = s.name.trim().toLowerCase();
      const group = byName.get(key);
      if (group) group.push(s);
      else byName.set(key, [s]);
    });
    return Array.from(byName.values()).filter((g) => g.length > 1);
  })();

  // Monthly waste = keep the cheapest of each duplicate group, drop the rest.
  const monthlyWaste = duplicateGroups.reduce((acc, g) => {
    const costs = g.map(toMonthly).sort((a, b) => a - b);
    return acc + costs.slice(1).reduce((sum, c) => sum + c, 0);
  }, 0);

  // Cash leaving in the next 7 days (full charge amounts, not normalized).
  const dueSoonTotal = activeSubs.reduce((acc, s) => {
    if (!s.next_billing_date) return acc;
    const d = new Date(`${s.next_billing_date}T00:00:00`);
    if (Number.isNaN(d.getTime())) return acc;
    const days = Math.round((d.getTime() - todayStart.getTime()) / 86400000);
    return days >= 0 && days <= 7 ? acc + (Number(s.cost) || 0) : acc;
  }, 0);

  const largestSub = activeSubs.reduce<Subscription | null>(
    (m, s) => (!m || (Number(s.cost) || 0) > (Number(m.cost) || 0) ? s : m),
    null
  );

  // 6-month charge projection built from real billing dates and cycles.
  const monthlyProjections = (() => {
    const now = new Date();
    const out: { label: string; total: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const start = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() + i + 1, 0, 23, 59, 59);
      let total = 0;
      for (const s of activeSubs) {
        if (!s.next_billing_date) continue;
        const first = new Date(`${s.next_billing_date}T00:00:00`);
        if (Number.isNaN(first.getTime()) || first > end) continue;
        const cost = Number(s.cost) || 0;
        const cycle = (s.billing_cycle || 'Monthly').toLowerCase();
        if (cycle === 'weekly') {
          const d = new Date(first);
          while (d <= end) {
            if (d >= start) total += cost;
            d.setDate(d.getDate() + 7);
          }
        } else if (cycle === 'quarterly' || cycle === 'half-yearly' || cycle === 'yearly') {
          const step = cycle === 'quarterly' ? 3 : cycle === 'half-yearly' ? 6 : 12;
          const occurrence = new Date(first);
          while (occurrence < start) occurrence.setMonth(occurrence.getMonth() + step);
          if (occurrence >= start && occurrence <= end) total += cost;
        } else {
          total += cost;
        }
      }
      out.push({ label: start.toLocaleString('en-US', { month: 'short' }), total });
    }
    return out;
  })();

  // Annualized spend by category (Yearly view of the chart).
  const categoryProjections = (() => {
    const m = new Map<string, number>();
    activeSubs.forEach((s) => {
      const key = s.category || 'Other';
      m.set(key, (m.get(key) || 0) + toYearly(s));
    });
    return Array.from(m.entries())
      .map(([label, total]) => ({ label, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  })();

  const bars = graphPeriod === 'Monthly' ? monthlyProjections : categoryProjections;
  const maxBar = bars.reduce((m, b) => Math.max(m, b.total), 0);

  const upcomingQueue = [...upcomingSubs].sort((a, b) =>
    String(a.next_billing_date).localeCompare(String(b.next_billing_date))
  );

  const filterCategories = [
    'All',
    ...Array.from(new Set(allSubscriptions.map((s) => s.category).filter((c): c is string => Boolean(c)))),
  ];

  // Activity feed derived from the user's real data — no fabricated events.
  const activities: Activity[] = (() => {
    const events: Activity[] = [];
    const in7 = new Date(todayStart);
    in7.setDate(in7.getDate() + 7);
    upcomingSubs.forEach((s) => {
      const d = new Date(`${s.next_billing_date}T00:00:00`);
      if (Number.isNaN(d.getTime()) || d < todayStart || d > in7) return;
      const days = Math.round((d.getTime() - todayStart.getTime()) / 86400000);
      events.push({
        id: `renew-${s.id}`,
        message: `${s.name} renews ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`,
        meta: `${formatCurrency(Number(s.cost) || 0)} · ${s.next_billing_date}`,
        tone: days <= 2 ? 'warning' : 'info',
      });
    });
    if (duplicateGroups.length > 0) {
      events.push({
        id: 'duplicates',
        message: `${duplicateGroups.length} duplicate service group${duplicateGroups.length > 1 ? 's' : ''} detected`,
        meta: `Save ${formatCurrency(monthlyWaste)}/mo`,
        tone: 'warning',
      });
    }
    if (events.length === 0) {
      events.push({
        id: 'clear',
        message: 'No renewals in the next 7 days',
        meta: 'All clear',
        tone: 'success',
      });
    }
    return events.slice(0, 5);
  })();

  const displayRenewals: Subscription[] = allSubscriptions.slice(0, 5);

  return (
    <div className="space-y-6 text-slate-200 max-w-7xl mx-auto page-transition">

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-white via-[#D5F5EF] to-[#7FE7D9]">
            {getGreeting()}
          </h1>
          <p className="text-xs text-slate-300 font-medium mt-1">
            Here's your live, dynamic subscription overview.
          </p>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="ppa-btn ppa-btn--primary ppa-btn--tab px-4 shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" strokeWidth={2.4} /> Add Subscription
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

        <div
          onClick={() => navigate('/subscriptions?status=Active')}
          className="glass-card-lighter-zenta p-4 rounded-2xl border-l-4 border-l-[#A78BFA] glow-violet cursor-pointer hover:scale-[1.02] transition-transform duration-200 space-y-1.5 group"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Active Subscriptions</span>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white shadow-[0_4px_12px_rgba(0,0,0,0.28)]"><CreditCard className="h-3.5 w-3.5 text-[#7C3AED]" /></span>
          </div>
          <div className="text-3xl font-black text-white">
            {activeCount}
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#A78BFA] font-semibold">Active queue →</span>
            <button
              onClick={(e) => { e.stopPropagation(); setActiveModal('active'); }}
              className="text-slate-400 hover:text-white underline"
            >
              Quick Details
            </button>
          </div>
        </div>

        <div
          onClick={() => navigate('/analytics?period=monthly')}
          className="glass-card-lighter-zenta p-4 rounded-2xl border-l-4 border-l-[#5FD1C1] glow-teal cursor-pointer hover:scale-[1.02] transition-transform duration-200 space-y-1.5 group"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Monthly Spending</span>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white shadow-[0_4px_12px_rgba(0,0,0,0.28)]"><TrendingUp className="h-3.5 w-3.5 text-[#0E9384]" /></span>
          </div>
          <div className="text-3xl font-black text-white font-mono">
            {formatCurrency(currentMonthSpend)}
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#5FD1C1] font-semibold">Monthly analytics →</span>
            <button
              onClick={(e) => { e.stopPropagation(); setActiveModal('monthly'); }}
              className="text-slate-400 hover:text-white underline"
            >
              Breakdown
            </button>
          </div>
        </div>

        <div
          onClick={() => navigate('/subscriptions?filter=upcoming')}
          className="glass-card-lighter-zenta p-4 rounded-2xl border-l-4 border-l-[#10B981] glow-emerald cursor-pointer hover:scale-[1.02] transition-transform duration-200 space-y-1.5 group"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Upcoming Renewals</span>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white shadow-[0_4px_12px_rgba(0,0,0,0.28)]"><Calendar className="h-3.5 w-3.5 text-[#059669]" /></span>
          </div>
          <div className="text-3xl font-black text-white">
            {upcomingCount}
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#10B981] font-semibold">Upcoming queue →</span>
            <button
              onClick={(e) => { e.stopPropagation(); setActiveModal('upcoming'); }}
              className="text-slate-400 hover:text-white underline"
            >
              Preview
            </button>
          </div>
        </div>

        <div
          onClick={() => navigate('/analytics?period=yearly')}
          className="glass-card-lighter-zenta p-4 rounded-2xl border-l-4 border-l-[#F59E0B] glow-amber cursor-pointer hover:scale-[1.02] transition-transform duration-200 space-y-1.5 group"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Yearly Spending</span>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white shadow-[0_4px_12px_rgba(0,0,0,0.28)]"><Sparkles className="h-3.5 w-3.5 text-[#D97706]" /></span>
          </div>
          <div className="text-3xl font-black text-white font-mono">
            {formatCurrency(yearlySpend)}
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#F59E0B] font-semibold">Yearly projection →</span>
            <button
              onClick={(e) => { e.stopPropagation(); setActiveModal('yearly'); }}
              className="text-slate-400 hover:text-white underline"
            >
              Overview
            </button>
          </div>
        </div>

      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

        <div className="lg:col-span-2 glass-card-lighter-zenta p-5 rounded-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-white">Subscription Spend Outlook</h3>
              <p className="text-[10px] text-slate-400">
                {graphPeriod === 'Monthly'
                  ? 'Projected charges for the next 6 months, from your real billing dates'
                  : 'Annualized spend by category (active subscriptions)'}
              </p>
            </div>

            <div className="flex items-center gap-1 bg-ink-950/70 p-1 rounded-full border border-white/12">
              <button
                onClick={() => setGraphPeriod('Monthly')}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
                  graphPeriod === 'Monthly'
                    ? 'bg-gradient-to-b from-[#0E9384] to-[#4FC1B7] text-white shadow-[0_4px_12px_rgba(14,147,132,0.35)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                onClick={() => setGraphPeriod('Yearly')}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
                  graphPeriod === 'Yearly'
                    ? 'bg-gradient-to-b from-[#0E9384] to-[#4FC1B7] text-white shadow-[0_4px_12px_rgba(14,147,132,0.35)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Yearly
              </button>
            </div>
          </div>

          {maxBar <= 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-400">
              {graphPeriod === 'Monthly'
                ? 'No upcoming charges in the next 6 months.'
                : 'No active subscriptions to summarize yet.'}
            </div>
          ) : (
            <div className="h-44 flex items-end justify-between gap-3 pt-6 px-2">
              {bars.map((bar) => {
                const pct = Math.max(bar.total > 0 ? 8 : 0, Math.round((bar.total / maxBar) * 100));
                return (
                  <div
                    key={bar.label}
                    title={`${bar.label}: ${formatCurrency(bar.total)}`}
                    className="flex-1 flex flex-col items-center gap-2 h-full justify-end group"
                  >
                    <span className="text-[9px] font-semibold text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity">
                      {formatCurrency(bar.total)}
                    </span>
                    <div
                      style={{ height: `${pct}%` }}
                      className="w-full max-w-[32px] rounded-t-lg bg-gradient-to-t from-[#0B6E63] via-[#3EB5A9] to-[#69DDC9] group-hover:scale-105 transition-all shadow-[0_0_14px_rgba(14,147,132,0.35)]"
                    />
                    <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[64px]">{bar.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-2xl flex flex-col justify-between border-t-2 border-t-[#10B981] space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[#10B981]">
              <Sparkles className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-extrabold text-white">Smart Savings</h3>
            </div>

            <p className="text-xs text-slate-400">
              {monthlyWaste > 0 ? 'Potential savings detected' : 'Duplicate scan result'}
            </p>

            <div className="text-3xl font-black text-emerald-400 py-1 font-mono">
              {formatCurrency(monthlyWaste)}
              <span className="text-xs text-slate-400 font-normal">/month</span>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              {monthlyWaste > 0
                ? `${duplicateGroups.length} duplicate service group${duplicateGroups.length > 1 ? 's' : ''} found. Keeping only the cheapest of each saves this every month.`
                : 'No duplicate services found — every active subscription is unique. We scan your real data for repeated services.'}
            </p>
          </div>

          <button
            onClick={() => navigate('/analytics')}
            className="ppa-btn ppa-btn--primary ppa-btn--block cursor-pointer"
          >
            <span>View Insights</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

      </div>

      <div className="glass-card-lighter-zenta p-5 rounded-2xl space-y-3">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h3 className="text-base font-extrabold text-white">Active Subscriptions List</h3>
          <button
            onClick={() => navigate('/subscriptions')}
            className="text-xs font-bold text-[#7FE7D9] hover:underline flex items-center gap-1"
          >
            Manage All Subscriptions <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          {displayRenewals.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">No subscriptions added yet. Click "Add Subscription" to create your first one.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 uppercase text-[9px] tracking-wider">
                  <th className="py-2 px-3">Service</th>
                  <th className="py-2 px-3">Category</th>
                  <th className="py-2 px-3">Amount</th>
                  <th className="py-2 px-3">Renewal</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 font-medium">
                {displayRenewals.map((item: Subscription) => (
                  <tr key={item.id} className="hover:bg-white/5 transition">
                    <td className="py-2.5 px-3 font-bold text-white">{item.name}</td>
                    <td className="py-2.5 px-3 text-slate-400">{item.category}</td>
                    <td className="py-2.5 px-3 font-bold text-[#7FE7D9]">
                      {formatCurrency(item.cost)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">{item.next_billing_date}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                          STATUS_STYLES[(item.status || '').toLowerCase()] ??
                          'bg-warning-soft text-warning border-warning-border'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-2">
                      <button
                        onClick={() => setSelectedSub(item)}
                        className="px-3 py-1 rounded-full bg-white/[0.05] border border-white/12 hover:border-[#69DDC9]/45 hover:bg-white/10 text-xs font-semibold text-white transition inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-[#7FE7D9]" /> View
                      </button>
                      <button
                        onClick={() => setEditingSub(item)}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/12 hover:bg-white/10 text-xs font-semibold text-white transition inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3 text-[#7FE7D9]" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="glass-card-lighter-zenta p-5 rounded-2xl space-y-3">
        <h3 className="text-base font-extrabold text-white border-b border-white/10 pb-2">
          Recent Activity
        </h3>

        <div className="space-y-2">
          {activities.map((act) => (
            <div key={act.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.03] border border-white/8 text-xs">
              <div className="flex items-center gap-2.5">
                {act.tone === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />}
                {act.tone === 'info' && <Calendar className="w-4 h-4 text-teal-400 shrink-0" />}
                {act.tone === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                <span className="font-semibold text-white">{act.message}</span>
              </div>
              <span className="text-[10px] text-slate-400 font-mono">{act.meta}</span>
            </div>
          ))}
        </div>
      </div>

      {activeModal === 'active' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card-lighter-zenta max-h-[calc(100vh-2rem)] overflow-y-auto p-6 rounded-2xl w-full max-w-lg relative space-y-4">
            <button onClick={() => setActiveModal(null)} className="absolute top-4 right-4 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>

            <h3 className="flex w-full items-center justify-center gap-2 text-center text-base font-black text-[#A78BFA]">
              <CreditCard className="w-5 h-5" /> Active Subscriptions ({activeCount})
            </h3>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
                <Filter className="w-3 h-3" /> Category:
              </span>
              {filterCategories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setActiveFilterCategory(cat)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    activeFilterCategory === cat ? 'bg-[#3EB5A9] text-white' : 'bg-white/[0.05] text-slate-400'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
              {allSubscriptions
                .filter((s) => activeFilterCategory === 'All' || s.category === activeFilterCategory)
                .map((sub) => (
                  <div key={sub.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-white">{sub.name}</p>
                      <p className="text-[10px] text-slate-400">{sub.category} • {sub.billing_cycle}</p>
                    </div>
                    <span className="text-xs font-bold text-[#A78BFA]">{formatCurrency(sub.cost)}</span>
                  </div>
                ))}
            </div>

            <button onClick={() => setActiveModal(null)} className="ppa-btn ppa-btn--ghost ppa-btn--block">
              Close Overview
            </button>
          </div>
        </div>
      )}

      {activeModal === 'monthly' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card-lighter-zenta max-h-[calc(100vh-2rem)] overflow-y-auto p-6 rounded-2xl w-full max-w-lg relative space-y-4">
            <button onClick={() => setActiveModal(null)} className="absolute top-4 right-4 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>

            <h3 className="flex w-full items-center justify-center gap-2 text-center text-base font-black text-[#5FD1C1]">
              <DollarSign className="w-5 h-5" /> Monthly Spending Breakdown
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-[#5FD1C1]/30">
                <p className="text-[9px] text-slate-400 uppercase font-bold">Monthly Total</p>
                <p className="text-xs font-black text-white font-mono">{formatCurrency(currentMonthSpend)}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10">
                <p className="text-[9px] text-slate-400 uppercase font-bold">Yearly Projection</p>
                <p className="text-xs font-black text-white font-mono">{formatCurrency(yearlySpend)}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-[#10B981]/30">
                <p className="text-[9px] text-slate-400 uppercase font-bold">Due in 7 Days</p>
                <p className="text-xs font-black text-emerald-400 font-mono">{formatCurrency(dueSoonTotal)}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-[#F59E0B]/30">
                <p className="text-[9px] text-slate-400 uppercase font-bold">Largest Sub</p>
                <p className="text-xs font-black text-white font-mono truncate" title={largestSub?.name}>
                  {largestSub ? formatCurrency(largestSub.cost) : '—'}
                </p>
                <p className="text-[9px] text-slate-400 truncate">{largestSub?.name ?? 'No active subs'}</p>
              </div>
            </div>

            <button onClick={() => setActiveModal(null)} className="ppa-btn ppa-btn--ghost ppa-btn--block">
              Close Breakdown
            </button>
          </div>
        </div>
      )}

      {activeModal === 'upcoming' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card-lighter-zenta max-h-[calc(100vh-2rem)] overflow-y-auto p-6 rounded-2xl w-full max-w-lg relative space-y-4">
            <button onClick={() => setActiveModal(null)} className="absolute top-4 right-4 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>

            <h3 className="flex w-full items-center justify-center gap-2 text-center text-base font-black text-[#10B981]">
              <Sparkles className="w-5 h-5" /> Upcoming Payments Queue
            </h3>

            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {upcomingQueue.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">No scheduled renewals yet.</p>
              ) : (
                upcomingQueue.map((sub) => (
                  <div key={sub.id} className="p-3 rounded-xl bg-white/[0.03] border border-[#10B981]/30 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-white">{sub.name}</p>
                      <p className="text-[10px] text-slate-400">{renewalLabel(String(sub.next_billing_date))}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-[#10B981] font-mono">{formatCurrency(sub.cost)}</p>
                      <p className="text-[9px] text-[#7FE7D9]">{sub.auto_renewal ? 'Auto-Renew' : 'Manual'}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <button onClick={() => setActiveModal(null)} className="ppa-btn ppa-btn--ghost ppa-btn--block">
              Close Preview
            </button>
          </div>
        </div>
      )}

      {activeModal === 'yearly' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card-lighter-zenta max-h-[calc(100vh-2rem)] overflow-y-auto p-6 rounded-2xl w-full max-w-lg relative space-y-4">
            <button onClick={() => setActiveModal(null)} className="absolute top-4 right-4 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>

            <h3 className="flex w-full items-center justify-center gap-2 text-center text-base font-black text-[#F59E0B]">
              <Calendar className="w-5 h-5" /> Yearly Spending Projections
            </h3>

            <div className="p-3 rounded-xl bg-white/[0.03] border border-[#F59E0B]/30 text-center space-y-1">
              <p className="text-[10px] text-slate-400 uppercase font-semibold">Projected Annual Cost</p>
              <p className="text-xl font-black text-white font-mono">{formatCurrency(yearlySpend)}</p>
            </div>

            <button onClick={() => setActiveModal(null)} className="ppa-btn ppa-btn--ghost ppa-btn--block">
              Close Overview
            </button>
          </div>
        </div>
      )}

      <SubscriptionDetailModal subscription={selectedSub} onClose={() => setSelectedSub(null)} />

      <AddSubscriptionModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        onSuccess={fetchSubscriptions}
      />

      {editingSub && (
        <EditSubscriptionModal
          isOpen={!!editingSub}
          subscription={editingSub}
          onClose={() => setEditingSub(null)}
          onSuccess={fetchSubscriptions}
        />
      )}

    </div>
  );
};
