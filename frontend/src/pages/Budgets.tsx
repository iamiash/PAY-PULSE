import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Target, Plus, Pencil, Trash2, AlertTriangle, Wallet as WalletIcon, TrendingUp, X } from 'lucide-react';
import { budgetApi } from '../api/budgetApi';
import { getApiErrorMessage } from '../api/errors';
import { subscriptionApi } from '../api/subscriptionApi';
import { userApi } from '../api/userApi';
import type { BudgetOut, CategoryOut } from '../api/types';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Skeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import { formatCurrency } from '../utils/formatters';

interface BudgetForm {
  category_id: number | 'overall';
  period: 'monthly' | 'yearly';
  limit_amount: string;
  alert_threshold_pct: number;
}

const emptyForm: BudgetForm = { category_id: 'overall', period: 'monthly', limit_amount: '', alert_threshold_pct: 80 };

export const Budgets: React.FC = () => {
  const { showToast } = useToast();
  const [budgets, setBudgets] = useState<BudgetOut[]>([]);
  const [categories, setCategories] = useState<CategoryOut[]>([]);
  const [currency, setCurrency] = useState('BDT');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BudgetOut | null>(null);
  const [form, setForm] = useState<BudgetForm>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<BudgetOut | null>(null);

  const load = useCallback(async () => {
    try {
      const [b, cats, prefs] = await Promise.all([
        budgetApi.list(),
        subscriptionApi.categories().catch(() => []),
        userApi.preferences().catch(() => null),
      ]);
      setBudgets(b);
      setCategories(cats as CategoryOut[]);
      const preferredCurrency = prefs?.data?.currency;
      if (typeof preferredCurrency === 'string') setCurrency(preferredCurrency);
    } catch {
      showToast('Could not load budgets.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);
  useRealtimeRefresh(load, /subscription|budget|billing/i);

  const totals = useMemo(() => {
    const monthly = budgets.filter((b) => b.period === 'monthly');
    return {
      limit: monthly.reduce((s, b) => s + b.limit_amount, 0),
      spent: monthly.reduce((s, b) => s + b.spent, 0),
      alerts: budgets.filter((b) => b.used_pct >= b.alert_threshold_pct).length,
    };
  }, [budgets]);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setModalOpen(true); };
  const openEdit = (b: BudgetOut) => {
    setEditing(b);
    setForm({
      category_id: b.category_id ?? 'overall',
      period: (b.period as 'monthly' | 'yearly') || 'monthly',
      limit_amount: String(b.limit_amount),
      alert_threshold_pct: b.alert_threshold_pct,
    });
    setModalOpen(true);
  };

  const save = async () => {
    const amount = parseFloat(form.limit_amount);
    if (!amount || amount <= 0) { showToast('Enter a valid monthly limit.', 'error'); return; }
    setSaving(true);
    try {
      const body = {
        category_id: form.category_id === 'overall' ? null : Number(form.category_id),
        period: form.period,
        limit_amount: amount,
        currency,
        alert_threshold_pct: form.alert_threshold_pct,
      };
      if (editing) {
        await budgetApi.update(editing.id, body);
        showToast('Budget updated.');
      } else {
        await budgetApi.create(body);
        showToast('Budget created.');
      }
      setModalOpen(false);
      await load();
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err, 'Could not save budget.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (b: BudgetOut) => {
    try {
      await budgetApi.update(b.id, { is_active: !b.is_active });
      await load();
    } catch {
      showToast('Could not update budget.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await budgetApi.remove(deleteTarget.id);
      showToast('Budget deleted.');
      await load();
    } catch {
      showToast('Could not delete budget.', 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  const barColor = (b: BudgetOut) =>
    b.used_pct >= 100 ? 'bg-red-500' : b.used_pct >= b.alert_threshold_pct ? 'bg-amber-400' : 'bg-emerald-400';

  if (loading) {
    return (
      <div className="space-y-6 animate-fadeIn">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-44" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Summary strip */}
      <div className="glass-card-3d rounded-3xl p-6 border border-white/10 text-white">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2"><Target className="w-5 h-5 text-[#69DDC9]" /> Budgets</h1>
            <p className="text-sm text-slate-400 mt-1">Track monthly spending per category and get warned before you overshoot.</p>
          </div>
          <button
            onClick={openCreate}
            className="btn-slant btn-page-primary flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition shadow-[0_8px_20px_rgba(105,221,201,0.25)]"
          >
            <Plus className="w-4 h-4" /> New Budget
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-3 mt-6">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-4">
            <p className="text-xs text-slate-400">Monthly limits</p>
            <p className="text-lg font-bold mt-1 flex items-center gap-2"><WalletIcon className="w-4 h-4 text-[#69DDC9]" />{formatCurrency(totals.limit, currency)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-4">
            <p className="text-xs text-slate-400">Projected spend this month</p>
            <p className="text-lg font-bold mt-1 flex items-center gap-2"><TrendingUp className="w-4 h-4 text-teal-400" />{formatCurrency(totals.spent, currency)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-4">
            <p className="text-xs text-slate-400">Budgets over threshold</p>
            <p className={`text-lg font-bold mt-1 flex items-center gap-2 ${totals.alerts ? 'text-amber-400' : ''}`}>
              <AlertTriangle className="w-4 h-4" /> {totals.alerts}
            </p>
          </div>
        </div>
      </div>

      {budgets.length === 0 ? (
        <div className="glass-card-3d rounded-3xl p-12 border border-white/10 text-center text-white">
          <Target className="w-10 h-10 mx-auto text-[#B8B8AC]" />
          <p className="mt-4 font-semibold">No budgets yet</p>
          <p className="text-sm text-slate-400 mt-1">Create your first category budget to get overspend alerts.</p>
          <button onClick={openCreate} className="btn-slant btn-page-primary mt-5 px-5 py-2.5 rounded-xl font-semibold text-sm transition">
            <Plus className="w-4 h-4 inline -mt-0.5 mr-1" /> New Budget
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {budgets.map((b) => (
            <div key={b.id} className={`glass-card-3d rounded-3xl p-5 border text-white ${b.is_active ? 'border-white/10' : 'border-white/5 opacity-60'}`}>
              <div className="flex items-start justify-between">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{b.category?.name || 'Overall spending'}</p>
                  <p className="text-xs text-slate-400 capitalize">{b.period} · alerts at {b.alert_threshold_pct}%</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => toggleActive(b)} title={b.is_active ? 'Pause this budget' : 'Resume this budget'}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition ${b.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-slate-300'}`}>
                    {b.is_active ? 'Active' : 'Paused'}
                  </button>
                  <button onClick={() => openEdit(b)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition" title="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setDeleteTarget(b)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition" title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="mt-4">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-bold">{formatCurrency(b.spent, b.currency || currency)}</span>
                  <span className="text-slate-400">of {formatCurrency(b.limit_amount, b.currency || currency)}</span>
                </div>
                <div className="mt-2 h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${barColor(b)}`} style={{ width: `${Math.min(100, b.used_pct)}%` }} />
                </div>
                <p className={`mt-2 text-xs ${b.used_pct >= 100 ? 'text-red-400' : b.used_pct >= b.alert_threshold_pct ? 'text-amber-400' : 'text-slate-400'}`}>
                  {b.used_pct >= 100
                    ? `Over budget by ${formatCurrency(b.spent - b.limit_amount, b.currency || currency)}`
                    : `${formatCurrency(Math.max(0, b.limit_amount - b.spent), b.currency || currency)} left · ${b.used_pct.toFixed(0)}% used`}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / edit modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="glass-card-3d rounded-2xl max-w-md w-full p-6 text-white border border-[#69DDC9]/40 bg-gradient-to-b from-[#1E293B]/95 to-[#1A1D27]/98 shadow-[0_25px_50px_rgba(0,0,0,0.85)]">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{editing ? 'Edit Budget' : 'New Budget'}</h2>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-xl bg-[#1A1C25] text-slate-400 hover:text-white transition"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-4 mt-5">
              <div>
                <label className="text-xs text-slate-400">Category</label>
                <select
                  value={form.category_id}
                  onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value === 'overall' ? 'overall' : Number(e.target.value) }))}
                  className="mt-1 w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/60 outline-none"
                >
                  <option value="overall" className="bg-[#1A1C25]">Overall (all categories)</option>
                  {categories.map((c) => <option key={c.id} value={c.id} className="bg-[#1A1C25]">{c.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400">Limit ({currency})</label>
                  <input
                    type="number" min={0} step="0.01" value={form.limit_amount} placeholder="5000"
                    onChange={(e) => setForm((f) => ({ ...f, limit_amount: e.target.value }))}
                    className="mt-1 w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/60 outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400">Period</label>
                  <select
                    value={form.period}
                    onChange={(e) => setForm((f) => ({ ...f, period: e.target.value as 'monthly' | 'yearly' }))}
                    className="mt-1 w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/60 outline-none"
                  >
                    <option value="monthly" className="bg-[#1A1C25]">Monthly</option>
                    <option value="yearly" className="bg-[#1A1C25]">Yearly</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-400">Alert me at {form.alert_threshold_pct}% usage</label>
                <input
                  type="range" min={50} max={100} step={5} value={form.alert_threshold_pct}
                  onChange={(e) => setForm((f) => ({ ...f, alert_threshold_pct: Number(e.target.value) }))}
                  className="mt-2 w-full accent-[#69DDC9]"
                />
              </div>
              <div className="flex gap-3 pt-1">
                <button onClick={() => setModalOpen(false)} className="btn-slant flex-1 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-slate-300 hover:bg-white/10 transition">Cancel</button>
                <button onClick={save} disabled={saving} className="btn-slant btn-page-primary flex-1 px-4 py-2.5 rounded-xl font-semibold text-sm transition disabled:opacity-60">
                  {saving ? 'Saving…' : editing ? 'Save changes' : 'Create budget'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Delete budget"
        message={`Delete the ${deleteTarget?.category?.name || 'overall'} ${deleteTarget?.period} budget? This won't affect any subscriptions.`}
        confirmText="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default Budgets;