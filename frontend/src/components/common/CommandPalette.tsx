import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Command, CreditCard, FileText, Gauge, Search, ShieldCheck, WalletCards, X } from 'lucide-react';
import { subscriptionApi } from '../../api/subscriptionApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Subscription } from '../../types';

interface ActionItem { id: string; title: string; subtitle: string; path: string; icon: React.ReactNode; }

export const CommandPalette: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [subs, setSubs] = useState<Subscription[]>([]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(v => !v); } if (e.key === 'Escape') setOpen(false); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  useEffect(() => { if (!open || !query.trim()) { setSubs([]); return; } let cancelled = false; const timer = window.setTimeout(() => { subscriptionApi.search(query.trim()).then(r => { if (!cancelled) setSubs(r.data || []); }).catch(() => showToast('Command search failed.', 'error')); }, 180); return () => { cancelled = true; window.clearTimeout(timer); }; }, [open, query, showToast]);
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(String(user?.role || '').toUpperCase());
  const staticActions = useMemo<ActionItem[]>(() => { const base: ActionItem[] = [
    { id: 'dashboard', title: 'Dashboard', subtitle: 'Personal overview', path: '/dashboard', icon: <Gauge className="h-4 w-4" /> },
    { id: 'subscriptions', title: 'Subscriptions', subtitle: 'Manage recurring services', path: '/subscriptions', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'wallet', title: 'Wallet', subtitle: 'Encrypted payment methods', path: '/wallet', icon: <WalletCards className="h-4 w-4" /> },
    { id: 'reports', title: 'Reports', subtitle: 'PDF reports and exports', path: '/reports', icon: <FileText className="h-4 w-4" /> },
    { id: 'analytics', title: 'Analytics', subtitle: 'Spending trends', path: '/analytics', icon: <BarChart3 className="h-4 w-4" /> },
  ]; if (isAdmin) base.push({ id: 'admin', title: 'Admin dashboard', subtitle: 'Control plane', path: '/admin/dashboard', icon: <ShieldCheck className="h-4 w-4" /> }, { id: 'admin-users', title: 'Admin users', subtitle: 'Audit, ban and analyze users', path: '/admin/users', icon: <ShieldCheck className="h-4 w-4" /> }, { id: 'admin-security', title: 'Security center', subtitle: 'Security events', path: '/admin/security', icon: <ShieldCheck className="h-4 w-4" /> }); return base; }, [isAdmin]);
  const items = useMemo(() => { const q = query.toLowerCase(); const pages = staticActions.filter(a => `${a.title} ${a.subtitle}`.toLowerCase().includes(q)); const subItems = subs.map(s => ({ id: `sub-${s.id}`, title: s.name, subtitle: `${s.category || 'Subscription'} · ${s.status}`, path: `/subscriptions`, icon: <CreditCard className="h-4 w-4" /> })); return [...pages, ...subItems].slice(0, 12); }, [query, staticActions, subs]);
  const go = (path: string) => { setOpen(false); setQuery(''); navigate(path); };
  if (!open) return null;
  return <div className="fixed inset-0 z-[150] bg-black/70 p-4 backdrop-blur-xl" onMouseDown={() => setOpen(false)}><section className="mx-auto mt-[10vh] w-full max-w-2xl overflow-hidden rounded-[2rem] border border-white/10 bg-[#080C16]/98 text-white shadow-[0_35px_120px_rgba(0,0,0,.65)]" onMouseDown={e => e.stopPropagation()}><div className="flex items-center gap-3 border-b border-white/10 px-5 py-4"><Command className="h-5 w-5 text-[#FECB6E]" /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Search pages, subscriptions, admin actions..." className="min-w-0 flex-1 bg-transparent text-sm font-bold outline-none placeholder:text-slate-600" /><button onClick={() => setOpen(false)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button></div><div className="max-h-[60vh] overflow-y-auto p-2 premium-scrollbar">{items.length ? items.map(item => <button key={item.id} onClick={() => go(item.path)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition hover:bg-white/[.06]"><span className="grid h-9 w-9 place-items-center rounded-2xl border border-white/10 bg-white/[.04] text-[#FECB6E]">{item.icon}</span><span><span className="block font-black text-white">{item.title}</span><span className="block text-xs font-semibold text-slate-500">{item.subtitle}</span></span></button>) : <div className="p-10 text-center text-sm font-bold text-slate-500"><Search className="mx-auto mb-3 h-8 w-8" />No command found.</div>}</div></section></div>;
};

export default CommandPalette;
