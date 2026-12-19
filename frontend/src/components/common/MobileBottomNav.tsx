import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, Gauge, Layers3, ShieldCheck, UserCog, WalletCards } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';

const userItems = [
  { to: '/dashboard', label: 'Home', icon: Gauge },
  { to: '/subscriptions', label: 'Subs', icon: Layers3 },
  { to: '/wallet', label: 'Wallet', icon: WalletCards },
  { to: '/analytics', label: 'Stats', icon: BarChart3 },
];
const adminItems = [
  { to: '/admin/dashboard', label: 'Admin', icon: ShieldCheck },
  { to: '/admin/users', label: 'Users', icon: UserCog },
  { to: '/admin/security', label: 'Security', icon: ShieldCheck },
  { to: '/admin/audit-logs', label: 'Audit', icon: BarChart3 },
];

export const MobileBottomNav: React.FC = () => {
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const location = useLocation();
  const role = String(user?.role || '').toUpperCase();
  const isAdminArea = location.pathname.startsWith('/admin') && ['ADMIN', 'SUPER_ADMIN'].includes(role);
  const items = isAdminArea ? adminItems : userItems;
  return <nav className="fixed inset-x-3 bottom-3 z-50 rounded-[1.6rem] border border-white/12 bg-ink-950/90 p-2 shadow-[0_20px_80px_rgba(0,0,0,.5)] backdrop-blur-2xl md:hidden"><div className="grid grid-cols-4 gap-1">{items.map((item, index) => { const Icon = item.icon; return <NavLink key={item.to} to={item.to} className={({ isActive }) => `relative flex flex-col items-center gap-1 rounded-2xl px-2 py-2 text-[10px] font-black transition ${isActive ? 'bg-gradient-to-b from-[#0E9384]/80 to-[#4FC1B7]/80 text-white shadow-[0_4px_14px_rgba(14,147,132,0.35)]' : 'text-slate-300 hover:bg-white/[.06] hover:text-white'}`}><Icon className="h-4 w-4" /><span>{item.label}</span>{index === 0 && unreadCount > 0 && <span className="absolute right-2 top-1 h-2 w-2 rounded-full bg-rose-400" />}</NavLink>; })}</div></nav>;
};

export default MobileBottomNav;
