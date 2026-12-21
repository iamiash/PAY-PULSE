import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { subscriptionApi } from '../api/subscriptionApi';
import { userApi } from '../api/userApi';
import { Subscription } from '../types';
import { formatCurrency, formatDate } from '../utils/formatters';
import { SubscriptionDetailModal } from '../components/subscriptions/SubscriptionDetailModal';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import {
  Calendar as CalendarIcon, DollarSign, Clock, RefreshCcw,
  ChevronLeft, ChevronRight, X, ShieldCheck, CheckCircle2, AlertCircle,
} from 'lucide-react';

const MONTH_LABEL = (y: number, m: number) =>
  new Date(y, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export const Renewals: React.FC = () => {
  const today = new Date();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [selectedDaySubs, setSelectedDaySubs] = useState<{ day: number; dateStr: string; items: Subscription[] } | null>(null);
  const [selectedSubForModal, setSelectedSubForModal] = useState<Subscription | null>(null);

  const fetchRenewals = useCallback(async () => {
    try {
      setLoading(true);
      const [subsRes, summaryRes] = await Promise.all([
        subscriptionApi.getAll(),
        userApi.summary().catch(() => null),
      ]);
      setSubscriptions(subsRes.data);
      setSummary(summaryRes?.data ?? null);
    } catch (err) {
      console.error('Failed to load renewals data', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchRenewals(); }, [fetchRenewals]);
  useRealtimeRefresh(fetchRenewals, /subscription|wallet|billing/i);

  // KPI figures — all from live endpoints, converted to the viewer's currency.
  const currency = typeof summary?.currency === 'string' ? summary.currency : 'BDT';
  const dueThisWeekTotal = Number(summary?.upcoming_7d_amount ?? 0);
  const dueThisMonthTotal = Number(summary?.monthly_spend ?? 0);
  const next30DaysCount = useMemo(() => {
    const in30 = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
    return subscriptions.filter((s) => {
      if (!s.next_billing_date || !['Active', 'Trial'].includes(String(s.status))) return false;
      const d = new Date(s.next_billing_date + 'T00:00:00');
      return d >= today && d <= in30;
    }).length;
// eslint-disable-next-line react-hooks/exhaustive-deps -- 'today' is a render-time clock; listing it would defeat the memo
  }, [subscriptions]);
  const autoRenewalsCount = subscriptions.filter((s) => s.auto_renewal && ['Active', 'Trial'].includes(String(s.status))).length;

  // Real calendar for the browsed month.
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startingDayOffset = (new Date(year, month, 1).getDay() + 6) % 7; // Mon-first grid
  const monthDays = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();

  const getSubsForDay = useCallback((dayNum: number) => {
    return subscriptions.filter((s) => {
      if (!s.next_billing_date) return false;
      const d = new Date(s.next_billing_date + 'T00:00:00');
      return d.getFullYear() === year && d.getMonth() === month && d.getDate() === dayNum;
    });
  }, [subscriptions, year, month]);

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setSelectedDaySubs(null);
  };

  const handleDateClick = (dayNum: number) => {
    const items = getSubsForDay(dayNum);
    setSelectedDaySubs({
      day: dayNum,
      dateStr: new Date(year, month, dayNum).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      items,
    });
  };

  const getPaymentBadge = (sub: Subscription) => {
    if (sub.card) return `${sub.card.card_type} •${sub.card.masked_card_number || ''}`;
    if (sub.bank) return `${sub.bank.bank_name} •${sub.bank.masked_account_number || ''}`;
    if (sub.mobile) return `${sub.mobile.provider.toUpperCase()} •${sub.mobile.mobile_number || ''}`;
    return 'Manual billing';
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8 text-[#F1F5F9] page-transition pb-12">

      {/* Centered Page Headline */}
      <div className="text-center space-y-1">
        <h2 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#69DDC9] to-[#3EB5A9] tracking-tight drop-shadow-md">
          Renewal Timeline & Schedule
        </h2>
        <p className="text-xs font-bold text-[#69DDC9]">Focuses entirely on when money will leave your accounts</p>
      </div>

      {/* Four KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card-lighter-zenta p-5 rounded-2xl border border-rose-500/30 space-y-1 relative overflow-hidden">
          <div className="flex justify-between items-center text-rose-400">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#B8B8AC]">Due This Week</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="text-2xl font-black text-rose-300">{formatCurrency(dueThisWeekTotal, currency)}</p>
          <p className="text-[10px] text-slate-400 font-semibold">Immediate upcoming deductions</p>
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-2xl border border-[#4FC1B7]/30 space-y-1 relative overflow-hidden">
          <div className="flex justify-between items-center text-[#69DDC9]">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#B8B8AC]">Monthly Spend</span>
            <DollarSign className="w-4 h-4" />
          </div>
          <p className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#8AEADB] to-[#69DDC9]">
            {formatCurrency(dueThisMonthTotal, currency)}
          </p>
          <p className="text-[10px] text-slate-400 font-semibold">Projected recurring billing</p>
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-2xl border border-teal-500/30 space-y-1 relative overflow-hidden">
          <div className="flex justify-between items-center text-teal-400">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#B8B8AC]">Next 30 Days</span>
            <CalendarIcon className="w-4 h-4" />
          </div>
          <p className="text-2xl font-black text-teal-300">{next30DaysCount} Subscriptions</p>
          <p className="text-[10px] text-slate-400 font-semibold">Scheduled renewal cycles</p>
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-2xl border border-emerald-500/30 space-y-1 relative overflow-hidden">
          <div className="flex justify-between items-center text-emerald-400">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#B8B8AC]">Auto-Renewals</span>
            <RefreshCcw className="w-4 h-4" />
          </div>
          <p className="text-2xl font-black text-emerald-300">{autoRenewalsCount} Active</p>
          <p className="text-[10px] text-slate-400 font-semibold">Automated bank/card debits</p>
        </div>
      </div>

      {/* Calendar Section */}
      <div className="glass-card-lighter-zenta p-6 rounded-3xl border border-[#4FC1B7]/30 space-y-5">
        <div className="flex items-center justify-between border-b border-[#4FC1B7]/20 pb-4">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[#69DDC9]" />
            <h3 className="text-lg font-black text-white">{MONTH_LABEL(year, month)} Renewal Calendar</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={() => shiftMonth(-1)} className="p-1.5 rounded-lg bg-[#141620] border border-[#4FC1B7]/30 text-slate-300 hover:text-[#69DDC9] hover:border-[#69DDC9]/50 transition" title="Previous month">
              <ChevronLeft className="w-4 h-4" />
            </button>
            {!isCurrentMonth && (
              <button onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()); }} className="px-2.5 py-1.5 rounded-lg bg-[#141620] border border-[#4FC1B7]/30 text-[10px] font-bold text-slate-300 hover:text-[#69DDC9] transition">
                Today
              </button>
            )}
            <button onClick={() => shiftMonth(1)} className="p-1.5 rounded-lg bg-[#141620] border border-[#4FC1B7]/30 text-slate-300 hover:text-[#69DDC9] hover:border-[#69DDC9]/50 transition" title="Next month">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-bold text-[#B8B8AC]">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#69DDC9]"></span> Renewal Date</span>
          {loading && <span className="text-[10px] text-[#B8B8AC]">Loading…</span>}
        </div>

        {/* Calendar Grid Header */}
        <div className="grid grid-cols-7 text-center font-black text-xs text-[#69DDC9] pb-2 border-b border-[#4FC1B7]/10">
          <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
        </div>

        {/* Calendar Days Matrix */}
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: startingDayOffset }).map((_, idx) => (
            <div key={`empty-${idx}`} className="h-16 rounded-2xl bg-[#141620]/30 border border-transparent" />
          ))}
          {monthDays.map((day) => {
            const daySubs = getSubsForDay(day);
            const hasRenewal = daySubs.length > 0;
            const isToday = isCurrentMonth && day === today.getDate();
            return (
              <div
                key={day}
                onClick={() => handleDateClick(day)}
                className={`h-16 rounded-2xl p-2 flex flex-col justify-between border transition cursor-pointer relative group ${
                  hasRenewal
                    ? 'bg-gradient-to-b from-[#1E293B] to-[#1E2230] border-[#69DDC9]/60 shadow-[0_0_15px_rgba(105,221,201,0.2)] hover:scale-105'
                    : 'bg-[#171E25]/60 border-[#4FC1B7]/10 hover:border-[#4FC1B7]/30'
                } ${isToday ? 'ring-1 ring-teal-400/60' : ''}`}
              >
                <span className={`text-xs font-bold ${hasRenewal ? 'text-[#69DDC9]' : isToday ? 'text-teal-300' : 'text-[#B8B8AC]'}`}>{day}</span>
                {hasRenewal && (
                  <div className="flex flex-wrap gap-0.5">
                    {daySubs.slice(0, 3).map((s) => (
                      <span key={s.id} className="w-1.5 h-1.5 rounded-full bg-[#69DDC9]" title={s.name} />
                    ))}
                    {daySubs.length > 3 && <span className="text-[8px] text-[#69DDC9] font-bold">+{daySubs.length - 3}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Day Detail Drawer */}
      {selectedDaySubs && (
        <div className="glass-card-lighter-zenta p-6 rounded-3xl border border-[#69DDC9]/40 space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="flex items-center justify-between border-b border-[#4FC1B7]/20 pb-3">
            <h4 className="text-base font-black text-white">{selectedDaySubs.dateStr} — Renewals</h4>
            <button onClick={() => setSelectedDaySubs(null)} className="p-1.5 rounded-xl bg-[#141620] text-slate-400 hover:text-white transition">
              <X className="w-4 h-4" />
            </button>
          </div>
          {selectedDaySubs.items.length === 0 ? (
            <p className="text-xs text-[#B8B8AC] py-4 text-center">No renewals scheduled for this day.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {selectedDaySubs.items.map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setSelectedSubForModal(sub)}
                  className="text-left p-4 rounded-2xl bg-[#141620] border border-[#4FC1B7]/20 hover:border-[#69DDC9]/60 transition space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-white truncate">{sub.name}</p>
                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                      String(sub.status) === 'Active' ? 'bg-emerald-500/15 text-emerald-400'
                      : String(sub.status) === 'Trial' ? 'bg-teal-500/15 text-teal-400'
                      : 'bg-slate-500/15 text-slate-400'
                    }`}>{sub.status}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">{sub.plan_type} · {sub.billing_cycle}</span>
                    <span className="font-black text-[#69DDC9]">{formatCurrency(Number(sub.cost) || 0, String(sub.currency || currency))}</span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#B8B8AC]">
                    <span>{getPaymentBadge(sub)}</span>
                    {sub.auto_renewal
                      ? <span className="flex items-center gap-1 text-emerald-400"><CheckCircle2 className="w-3 h-3" /> Auto-renews</span>
                      : <span className="flex items-center gap-1 text-amber-400"><AlertCircle className="w-3 h-3" /> Manual</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
          <p className="text-[10px] text-[#B8B8AC] flex items-center gap-1.5 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-[#69DDC9]" />
            Reminder emails are sent per your reminder settings ({formatDate(selectedDaySubs?.items[0]?.next_billing_date)} shown per subscription).
          </p>
        </div>
      )}

      {selectedSubForModal && (
        <SubscriptionDetailModal
          subscription={selectedSubForModal}
          onClose={() => setSelectedSubForModal(null)}
        />
      )}
    </div>
  );
};

export default Renewals;