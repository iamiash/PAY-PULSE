import React, { useEffect, useMemo, useState } from 'react';
import { Search, Filter, RefreshCw, Lock, CreditCard, Landmark, Smartphone } from 'lucide-react';
import { adminApi } from '../api/adminApi';
import AdminWalletTable, { AdminWalletItem } from '../components/admin/AdminWalletTable';
import { getApiErrorMessage } from '../api/errors';

const safeText = (value: unknown) => String(value || '').toLowerCase();

export const AdminWallet: React.FC = () => {
  const [items, setItems] = useState<AdminWalletItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('ALL');

  const fetchWallet = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const res = await adminApi.getWallet({
        search: searchQuery.trim() || undefined,
        type: activeFilter !== 'ALL' ? activeFilter : undefined,
      });
      setItems((res.data || []) as AdminWalletItem[]);
    } catch (err) {
      console.error('Failed to fetch wallet items:', err);
      setErrorMessage(getApiErrorMessage(err, 'Unable to load admin wallet registry.'));
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(fetchWallet, 180);
    return () => window.clearTimeout(timer);
// eslint-disable-next-line react-hooks/exhaustive-deps -- effect inputs are listed; the fetcher intentionally closes over them
  }, [searchQuery, activeFilter]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const query = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !query ||
        safeText(item.user_id).includes(query) ||
        safeText(item.user_name).includes(query) ||
        safeText(item.provider).includes(query) ||
        safeText(item.masked_identifier).includes(query) ||
        safeText(item.type).includes(query);

      if (activeFilter === 'ALL') return matchesSearch;
      const type = safeText(item.type).replace(/\s+/g, '_');
      return matchesSearch && type === activeFilter.toLowerCase();
    });
  }, [items, searchQuery, activeFilter]);

  const summary = useMemo(() => {
    const card = items.filter((item) => safeText(item.type) === 'card').length;
    const bank = items.filter((item) => safeText(item.type) === 'bank').length;
    const mobile = items.filter((item) => safeText(item.type).includes('mobile')).length;
    return { card, bank, mobile, total: items.length };
  }, [items]);

  return (
    <div className="py-5 px-4 max-w-7xl mx-auto space-y-5 page-transition w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#69DDC9] to-[#5FD1C1]">
            Admin PCI Payment Directory
          </h1>
          <p className="text-xs font-bold text-[#B8B8AC] mt-1 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-400" /> Masked card, bank and mobile wallet registry synchronized with backend v2
          </p>
        </div>
        <button
          onClick={fetchWallet}
          className="px-4 py-2 rounded-xl bg-[#1E293B] border border-[#69DDC9]/40 text-[#69DDC9] text-xs font-bold flex items-center gap-2 hover:bg-[#32364a] transition self-start md:self-auto shadow-md cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Registry
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Methods', value: summary.total, icon: Lock, color: 'text-[#69DDC9]' },
          { label: 'Cards', value: summary.card, icon: CreditCard, color: 'text-teal-300' },
          { label: 'Banks', value: summary.bank, icon: Landmark, color: 'text-emerald-300' },
          { label: 'Mobile', value: summary.mobile, icon: Smartphone, color: 'text-rose-300' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="glass-card-lighter-zenta rounded-2xl border border-white/10 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.color}`} />
              </div>
              <p className="mt-1 text-xl font-black text-white">{card.value}</p>
            </div>
          );
        })}
      </div>

      <div className="glass-card-lighter-zenta p-4 rounded-3xl border border-[#4FC1B7]/30 space-y-4 shadow-xl">
        {errorMessage && (
          <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs font-bold text-rose-200">
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 absolute left-3.5 top-3 text-[#69DDC9]" />
            <input
              type="text"
              placeholder="Search User ID, owner, provider, masked number..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#141620] text-xs font-semibold text-white pl-10 pr-4 py-2.5 rounded-2xl border border-[#4FC1B7]/20 focus:outline-none focus:border-[#69DDC9] transition"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          <Filter className="w-3.5 h-3.5 text-[#69DDC9] shrink-0 mr-1" />
          {['ALL', 'card', 'bank', 'mobile_banking'].map((type) => (
            <button
              key={type}
              onClick={() => setActiveFilter(type)}
              className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase whitespace-nowrap transition-all cursor-pointer ${
                activeFilter === type
                  ? 'bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] text-[#171E25] shadow-md'
                  : 'bg-[#141620] text-[#B8B8AC] hover:text-white border border-[#4FC1B7]/20'
              }`}
            >
              {type === 'ALL' ? 'All' : type.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <AdminWalletTable items={filteredItems} loading={loading} />
    </div>
  );
};

export default AdminWallet;
