import React from 'react';
import { ShieldCheck, CreditCard, Landmark, Smartphone, Lock } from 'lucide-react';

export interface AdminWalletItem {
  id: number;
  user_id: string;
  user_name: string;
  type: 'card' | 'bank' | 'mobile_banking' | string;
  provider: string;
  masked_identifier: string;
  status: 'ACTIVE' | 'PRIMARY' | 'DEFAULT' | 'INACTIVE' | string;
  created_at: string;
  updated_at?: string;
  subscriptions_count?: number;
}

export interface AdminWalletTableProps {
  items: AdminWalletItem[];
  loading: boolean;
}

const safe = (value: unknown, fallback = 'N/A') => String(value || fallback);

const prettyDate = (value?: string) => {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString();
};

export const AdminWalletTable: React.FC<AdminWalletTableProps> = ({ items, loading }) => {
  const getTypeIcon = (type: string) => {
    const t = safe(type, '').toLowerCase();
    if (t.includes('card') || t.includes('visa') || t.includes('mastercard')) {
      return <CreditCard className="w-4 h-4 text-teal-400" />;
    }
    if (t.includes('bank') && !t.includes('mobile')) {
      return <Landmark className="w-4 h-4 text-emerald-400" />;
    }
    return <Smartphone className="w-4 h-4 text-amber-400" />;
  };

  const getStatusBadge = (status: string) => {
    const st = safe(status, 'ACTIVE').toUpperCase();
    if (st === 'PRIMARY' || st === 'DEFAULT' || st === 'ACTIVE') {
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
    }
    return 'bg-slate-500/10 text-slate-400 border-slate-500/30';
  };

  return (
    <div className="glass-card-lighter-zenta rounded-3xl border border-[#4FC1B7]/30 overflow-hidden shadow-2xl">
      <div className="p-4 bg-[#141620]/80 border-b border-[#4FC1B7]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#69DDC9]" />
          <span className="text-xs font-black text-white uppercase tracking-wider">PCI-Compliant Masked Instruments</span>
        </div>
        <span className="text-[10px] font-bold text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-full border border-amber-500/30 inline-flex items-center gap-1 w-fit">
          <ShieldCheck className="w-3 h-3" /> Zero Plain-Text Retention
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#4FC1B7]/20 bg-[#141620] text-[10px] font-black text-[#69DDC9] uppercase tracking-wider">
              <th className="py-3.5 px-4">User ID</th>
              <th className="py-3.5 px-4">Owner</th>
              <th className="py-3.5 px-4">Type</th>
              <th className="py-3.5 px-4">Provider / Name</th>
              <th className="py-3.5 px-4">Masked Identifier</th>
              <th className="py-3.5 px-4">Linked Subs</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4">Created</th>
              <th className="py-3.5 px-4">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#4FC1B7]/10 text-xs font-semibold text-slate-200">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-[#69DDC9] font-bold animate-pulse">
                  Loading PCI Security Encrypted Records...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-400">
                  No payment methods registered matching filters.
                </td>
              </tr>
            ) : (
              items.map((item, index) => (
                <tr key={`${item.id}-${index}`} className="hover:bg-[#1E293B]/50 transition">
                  <td className="py-3 px-4 font-mono font-bold text-[#69DDC9] whitespace-nowrap">
                    {safe(item.user_id)}
                  </td>
                  <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                    {safe(item.user_name, 'Unknown User')}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-2 capitalize">
                      {getTypeIcon(item.type)}
                      <span>{safe(item.type, 'method').replace('_', ' ')}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-extrabold text-white whitespace-nowrap">
                    {safe(item.provider, 'Payment Method')}
                  </td>
                  <td className="py-3 px-4 font-mono font-bold text-slate-200 tracking-wider whitespace-nowrap">
                    {safe(item.masked_identifier, '••••')}
                  </td>
                  <td className="py-3 px-4 text-center font-mono font-black text-teal-300">
                    {Number(item.subscriptions_count || 0)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black border uppercase ${getStatusBadge(item.status)}`}>
                      {safe(item.status, 'ACTIVE')}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-400 text-[11px] whitespace-nowrap">
                    {prettyDate(item.created_at)}
                  </td>
                  <td className="py-3 px-4 text-slate-400 text-[11px] whitespace-nowrap">
                    {prettyDate(item.updated_at)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminWalletTable;
