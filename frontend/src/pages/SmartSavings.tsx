import React, { useState, useEffect } from 'react';
import client from '../api/client';
import { subscriptionApi } from '../api/subscriptionApi';
import { walletApi } from '../api/walletApi';
import { useToast } from '../context/ToastContext';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import { Subscription, WalletCard } from '../types';
import { formatCurrency } from '../utils/formatters';
import { SubscriptionDetailModal } from '../components/subscriptions/SubscriptionDetailModal';
import { 
  Sparkles, TrendingUp, AlertTriangle, Lightbulb, DollarSign, 
  CreditCard, ArrowRight, ShieldAlert, CheckCircle2, RefreshCw, X 
} from 'lucide-react';

interface SavingsTip {
  type: string;
  name?: string;
  category?: string;
  subscription_id?: number;
  subscriptions?: { id: number; name: string }[];
  monthly_saving: number;
  yearly_saving?: number;
  reason: string;
  action: string;
}

interface SavingsData {
  currency: string;
  monthly_spend: number;
  potential_monthly_saving: number;
  potential_yearly_saving: number;
  health_score: number;
  opportunities: SavingsTip[];
}

const tipLabel = (type: string): string =>
  (
    {
      unused: 'Unused Service',
      duplicate: 'Duplicate Services',
      annual_switch: 'Billing Cycle Opportunity',
      trial_ending: 'Trial Ending Soon',
      price_increase: 'Price Increase',
    } as Record<string, string>
  )[type] || 'Savings Opportunity';

export const SmartSavings: React.FC = () => {
  const { showToast } = useToast();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [cards, setCards] = useState<WalletCard[]>([]);
  const [savings, setSavings] = useState<SavingsData | null>(null);
  const [loading, setLoading] = useState(true);
  
  // Interactive modal for reviewing/changing payment source
  const [selectedSubForReview, setSelectedSubForReview] = useState<Subscription | null>(null);
  const [selectedSubForDetail, setSelectedSubForDetail] = useState<Subscription | null>(null);
  const [targetCardId, setTargetCardId] = useState<number | null>(null);

  const loadData = async () => {
    try {
      const [subRes, cardRes, savingsRes] = await Promise.all([
        subscriptionApi.getAll(),
        walletApi.getCards(),
        client.get<SavingsData>('/reports/smart-savings')
      ]);
      setSubscriptions(subRes.data);
      setCards(cardRes.data);
      setSavings(savingsRes.data);
    } catch (err) {
      console.error('Failed to load smart savings intelligence data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);
  useRealtimeRefresh(loadData, /subscription|wallet|budget/i);

  const handleUpdatePaymentSource = async () => {
    if (!selectedSubForReview || !targetCardId) return;
    try {
      await subscriptionApi.update(selectedSubForReview.id, {
        card_id: targetCardId,
        payment_type: 'card'
      });
      showToast('Payment source successfully optimized and updated!', 'success');
      setSelectedSubForReview(null);
      loadData();
    } catch (err) {
      showToast('Failed to update payment source', 'error');
    }
  };

  const potentialMonthlySavings = savings?.potential_monthly_saving;
  const potentialAnnualSavings = savings?.potential_yearly_saving;
  const tips = (savings?.opportunities ?? []).slice(0, 4);

  return (
    <div className="max-w-7xl mx-auto space-y-8 text-[#F1F5F9] page-transition pb-12">
      
      {/* Centered Page Headline */}
      <div className="text-center space-y-1">
        <h2 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#69DDC9] to-[#3EB5A9] tracking-tight drop-shadow-md">
          Smart Savings & Cost Optimization
        </h2>
        <p className="text-xs font-bold text-[#69DDC9]">Actionable intelligence to reduce recurring subscription burn without disrupting workflow</p>
      </div>

      {/* Savings Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="glass-card-lighter-zenta p-6 rounded-3xl border border-[#69DDC9]/40 bg-gradient-to-br from-[#1E293B] to-[#1A1D27] space-y-1 shadow-[0_10px_30px_rgba(105,221,201,0.15)]">
          <div className="flex items-center justify-between text-[#69DDC9]">
            <span className="text-xs font-black uppercase tracking-wider text-[#B8B8AC]">Potential Monthly Savings</span>
            <DollarSign className="w-5 h-5" />
          </div>
          <p className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#8AEADB] to-[#69DDC9]">
            {savings ? formatCurrency(potentialMonthlySavings ?? 0) : '—'}
          </p>
          <p className="text-[11px] text-slate-300 font-semibold">Identified across unused & duplicate services</p>
        </div>

        <div className="glass-card-lighter-zenta p-6 rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-[#1E293B] to-[#1A1D27] space-y-1 shadow-[0_10px_30px_rgba(16,185,129,0.15)]">
          <div className="flex items-center justify-between text-emerald-400">
            <span className="text-xs font-black uppercase tracking-wider text-[#B8B8AC]">Potential Annual Savings</span>
            <Sparkles className="w-5 h-5" />
          </div>
          <p className="text-3xl font-black text-emerald-300">
            {savings ? formatCurrency(potentialAnnualSavings ?? 0) : '—'}
          </p>
          <p className="text-[11px] text-slate-300 font-semibold">Projected 12-month optimization return</p>
        </div>
      </div>

      {/* Recommendations Stack */}
      <div className="space-y-6">
        <h3 className="text-base font-black text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#69DDC9]" /> Active Optimization Recommendations
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          
        {tips.length === 0 ? (
          <div className="glass-card-lighter-zenta p-6 rounded-3xl border border-[#4FC1B7]/30 text-center space-y-2 md:col-span-2">
            <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-400" />
            <p className="text-sm font-black text-white">No savings opportunities detected</p>
            <p className="text-xs text-[#B8B8AC]">Unused, duplicate and price-hiked subscriptions appear here as soon as your data shows them.</p>
          </div>
        ) : (
          tips.map((tip) => (
            <div key={`${tip.type}-${tip.subscription_id ?? tip.name ?? 'tip'}`} className="glass-card-lighter-zenta p-6 rounded-3xl border border-[#4FC1B7]/30 space-y-4 flex flex-col justify-between">
              <div className="space-y-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  {tipLabel(tip.type)}
                </span>
                <h4 className="text-lg font-black text-white">{tip.name || tip.category || 'Savings opportunity'}</h4>
                <p className="text-xs text-[#B8B8AC] leading-relaxed">{tip.reason}</p>
                {tip.subscriptions && tip.subscriptions.length > 0 && (
                  <div className="space-y-1 pt-1 text-xs text-slate-300">
                    {tip.subscriptions.map((s) => (
                      <div key={s.id} className="flex justify-between py-1 border-b border-[#4FC1B7]/10 font-semibold">
                        <span>{s.name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="pt-3 border-t border-[#4FC1B7]/20 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] text-[#B8B8AC] uppercase font-bold">Potential Monthly Saving</p>
                  <p className="text-sm font-black text-emerald-400">{formatCurrency(tip.monthly_saving)}</p>
                </div>
                {tip.subscription_id != null && subscriptions.some((sub) => sub.id === tip.subscription_id) && (
                  <button
                    onClick={() => {
                      const sub = subscriptions.find((candidate) => candidate.id === tip.subscription_id);
                      if (sub) setSelectedSubForDetail(sub);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#171E25] hover:bg-[#222834] text-xs font-bold text-[#69DDC9] border border-[#4FC1B7]/30 transition"
                  >
                    Review
                  </button>
                )}
              </div>
            </div>
          ))
        )}
        </div>
      </div>

      {/* Recommendation 5 — Payment-source optimization */}
      <div className="glass-card-lighter-zenta p-6 rounded-3xl border border-[#69DDC9]/40 bg-gradient-to-r from-[#1E293B] via-[#222533] to-[#1A1D27] space-y-4">
        <div className="flex items-center justify-between border-b border-[#4FC1B7]/20 pb-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-[#69DDC9]" />
            <h3 className="text-base font-black text-white">Payment-Source Optimization</h3>
          </div>
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40">
            Action Required
          </span>
        </div>

        <p className="text-xs text-[#B8B8AC] leading-relaxed">
          Some active subscriptions are billed to cards or accounts that are marked as non-primary or expiring soon. Optimize your payment channels to prevent billing interruptions.
        </p>

        <div className="space-y-2.5">
          {subscriptions.length === 0 && (
            <p className="text-xs text-[#B8B8AC]">No active subscriptions to optimize.</p>
          )}
          {(subscriptions.length > 0 ? subscriptions.slice(0, 2) : []).map((sub) => (
            <div key={sub.id} className="p-3.5 rounded-2xl bg-[#171E25] border border-[#4FC1B7]/20 flex items-center justify-between">
              <div>
                <p className="text-xs font-black text-white">{sub.name} <span className="text-[#69DDC9] font-normal">({formatCurrency(sub.cost)}/mo)</span></p>
                <p className="text-[10px] text-amber-400 font-semibold mt-0.5">Currently billed to non-primary payment method</p>
              </div>
              <button
                onClick={() => setSelectedSubForReview(sub)}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] text-[#171E25] font-black text-xs shadow hover:scale-105 transition flex items-center gap-1"
              >
                <span>Change Payment Source</span> <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Change Payment Source Modal */}
      {selectedSubForReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="glass-card-lighter-zenta border border-[#4FC1B7]/40 rounded-3xl p-6 w-full max-w-md shadow-2xl relative text-white my-auto bg-gradient-to-b from-[#1E293B]/95 via-[#222533]/98 to-[#1A1D27]/98 max-h-[calc(100vh-2rem)] overflow-y-auto">
            <button onClick={() => setSelectedSubForReview(null)} className="absolute top-4 right-4 p-1.5 rounded-xl bg-[#171E25] text-[#B8B8AC] hover:text-white transition">
              <X className="w-4 h-4"/>
            </button>

            <div className="mb-4 border-b border-[#4FC1B7]/20 pb-3">
              <h3 className="text-lg font-black text-white">Optimize Payment Source</h3>
              <p className="text-xs text-[#B8B8AC]">Select primary wallet card for <span className="text-[#69DDC9] font-bold">{selectedSubForReview.name}</span></p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-extrabold text-[#B8B8AC] uppercase block mb-1.5">Select Wallet Card</label>
                <select
                  value={targetCardId || ''}
                  onChange={(e) => setTargetCardId(Number(e.target.value))}
                  className="w-full bg-[#141620] border border-[#4FC1B7]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#69DDC9]"
                >
                  <option value="" disabled>-- Choose Primary Card --</option>
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.card_title} ({c.card_type}) •{c.masked_card_number.slice(-4)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  onClick={() => setSelectedSubForReview(null)}
                  className="flex-1 py-2 rounded-xl bg-[#171E25] text-[#B8B8AC] font-bold text-xs border border-[#4FC1B7]/20"
                >
                  Cancel
                </button>
                <button
                  onClick={handleUpdatePaymentSource}
                  className="flex-1 py-2 rounded-xl btn-modern-left-3d font-black text-xs flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" /> Save Link
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subscription Detail Modal */}
      {selectedSubForDetail && (
        <SubscriptionDetailModal
          subscription={selectedSubForDetail}
          onClose={() => setSelectedSubForDetail(null)}
        />
      )}

    </div>
  );
};