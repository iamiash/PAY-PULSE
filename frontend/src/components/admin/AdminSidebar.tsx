import React, { useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  CreditCard,
  Wallet,
  ShieldAlert,
  FileText,
  Settings,
  User as UserIcon,
  LogOut,
  ChevronRight,
  ShieldCheck,
  Activity,
  Crown,
  Layers,
  Megaphone,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ConfirmModal } from '../common/ConfirmModal';
import { PulseMark } from '../auth/PulseMark';

interface AdminSidebarProps {
  isExpanded: boolean;
  onToggleExpand: () => void;
}

type AdminNavItem = {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
};

const getInitials = (name?: string, fallback?: string) => {
  const source = String(name || fallback || 'Admin').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
};

const navClassName = (isExpanded: boolean, isActive: boolean) =>
  `group relative flex items-center overflow-hidden rounded-xl transition-all duration-200 ${
    isExpanded ? 'gap-2.5 px-2 py-1.5' : 'mx-auto h-9 w-9 justify-center px-0 py-0'
  } ${
    isActive
      ? 'border border-white/25 bg-gradient-to-b from-[#0E9384] to-[#4FC1B7] font-semibold text-white shadow-[0_6px_18px_rgba(14,147,132,0.4),inset_0_1px_0_rgba(255,255,255,0.25)]'
      : isExpanded
        ? 'border border-transparent font-semibold text-slate-300 hover:border-white/12 hover:bg-white/[0.06] hover:text-white'
        : 'border border-white/10 bg-white/[0.04] font-semibold text-slate-400 hover:border-[#69DDC9]/40 hover:bg-white/[0.08] hover:text-[#7FE7D9]'
  }`;

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ isExpanded, onToggleExpand }) => {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false);

  const adminName = user?.full_name || 'PAY-PULSE Admin';
  const adminId = user?.user_id || user?.email || 'ADM-ROOT';
  const roleLabel = String(user?.role || 'ADMIN').replace('_', ' ');

  const topNav: AdminNavItem[] = useMemo(
    () => [
      { name: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
      { name: 'Users', path: '/admin/users', icon: Users },
      { name: 'Subscriptions', path: '/admin/subscriptions', icon: CreditCard },
      { name: 'Categories', path: '/admin/categories', icon: Layers },
      { name: 'Wallet', path: '/admin/wallet', icon: Wallet },
    ],
    [],
  );

  const middleNav: AdminNavItem[] = useMemo(
    () => [
      { name: 'Broadcasts', path: '/admin/broadcasts', icon: Megaphone },
      { name: 'Security', path: '/admin/security', icon: ShieldAlert },
      { name: 'Audit Logs', path: '/admin/audit-logs', icon: FileText },
    ],
    [],
  );

  const bottomNav: AdminNavItem[] = useMemo(
    () => [
      { name: 'System Health', path: '/admin/system-health', icon: Activity },
      { name: 'Settings', path: '/admin/settings', icon: Settings },
      { name: 'Admin Profile', path: '/admin/profile', icon: UserIcon },
    ],
    [],
  );

  const requestSignOut = () => {
    setShowSignoutConfirm(true);
  };

  const confirmSignOut = () => {
    setShowSignoutConfirm(false);
    logout();
    navigate('/login', { replace: true });
  };

  const renderNavItem = (item: AdminNavItem) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.path}
        to={item.path}
        title={!isExpanded ? item.name : undefined}
        aria-label={item.name}
        className={({ isActive }) => navClassName(isExpanded, isActive)}
      >
        {isExpanded ? (
          <>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.06]">
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="truncate text-[11.5px] font-semibold tracking-wide">{item.name}</span>
          </>
        ) : (
          <Icon className="h-4 w-4 shrink-0" />
        )}
      </NavLink>
    );
  };

  return (
    <>
      <aside
        className={`fixed bottom-0 left-0 top-0 z-40 flex flex-col justify-between border-r border-white/10 bg-ink-950/95 shadow-[4px_0_28px_rgba(0,0,0,0.55)] backdrop-blur-2xl transition-all duration-300 ${
          isExpanded ? 'w-52' : 'w-12'
        }`}
        aria-label="PAY-PULSE admin navigation"
      >
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
          <div className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-white/10 bg-ink-950/95 px-2.5 backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-2 overflow-hidden">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-[#8AEADB]/40 bg-gradient-to-br from-[#0E9384]/40 to-[#69DDC9]/20 text-[#8AEADB] shadow-md">
                <PulseMark size={15} />
              </span>
              {isExpanded && (
                <div className="min-w-0">
                  <span className="block truncate text-[13px] font-extrabold tracking-tight text-white">
                    PAY-<span className="bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] bg-clip-text text-transparent">PULSE</span>
                    <span className="ml-1 text-[10px] font-bold text-slate-500">Admin</span>
                  </span>
                  <span className="block -mt-0.5 truncate text-[8px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Control Center
                  </span>
                </div>
              )}
            </div>

            <button
              onClick={onToggleExpand}
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/12 bg-white/[0.04] text-slate-400 transition hover:border-[#69DDC9]/50 hover:text-[#7FE7D9] hover:shadow-[0_0_16px_rgba(105,221,201,0.2)] active:translate-y-[1px] ${
                isExpanded ? '' : 'mx-auto'
              }`}
              title={isExpanded ? 'Collapse menu' : 'Expand menu'}
              aria-label={isExpanded ? 'Collapse menu' : 'Expand menu'}
              type="button"
            >
              <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {isExpanded && (
            <div className="m-2 rounded-2xl border border-white/10 bg-white/[0.04] p-2 shadow-inner">
              <div className="flex items-center gap-2">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#3EB5A9] to-[#4FC1B7] text-[10px] font-bold text-white">
                  {getInitials(adminName, adminId)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold text-white">{adminName}</p>
                  <p className="truncate text-[9px] font-semibold text-[#7FE7D9]">{adminId}</p>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-emerald-400/15 bg-emerald-400/10 px-2 py-1 text-[9px] font-black uppercase tracking-wider text-emerald-200">
                {roleLabel === 'SUPER ADMIN' ? <Crown className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
                {roleLabel}
              </div>
            </div>
          )}

          <div className="border-b border-white/8 px-1.5 py-3">
            {isExpanded && (
              <p className="mb-1 px-2 text-[9px] font-bold uppercase tracking-widest text-slate-500">
                Core Management
              </p>
            )}
            <div className="space-y-1">{topNav.map(renderNavItem)}</div>
          </div>

          <div className="px-1.5 py-3">
            {isExpanded && (
              <p className="mb-1 px-2 text-[9px] font-bold uppercase tracking-widest text-slate-500">
                Security & Compliance
              </p>
            )}
            <div className="space-y-1">{middleNav.map(renderNavItem)}</div>
          </div>
        </div>

        <div className="border-t border-white/10 bg-ink-950/95 p-1.5">
          {isExpanded && (
            <p className="mb-1 px-2 text-[9px] font-bold uppercase tracking-widest text-slate-500">
              Control & System
            </p>
          )}

          <div className="space-y-1">
            {bottomNav.map(renderNavItem)}

            <button
              onClick={requestSignOut}
              title={!isExpanded ? 'Sign Out' : undefined}
              aria-label="Sign Out"
              type="button"
              className={`group flex items-center rounded-xl border border-transparent text-xs font-bold text-rose-400 transition-all hover:border-rose-400/25 hover:bg-rose-950/50 hover:text-rose-200 ${
                isExpanded ? 'w-full gap-3 px-2.5 py-2 text-left' : 'mx-auto h-9 w-9 justify-center px-0 py-0'
              }`}
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {isExpanded && <span className="truncate">Sign Out</span>}
            </button>
          </div>
        </div>
      </aside>

      <ConfirmModal
        isOpen={showSignoutConfirm}
        title="Sign Out of Admin?"
        message="Are you sure you want to end this privileged admin session? For security, you will be returned to the sign in page."
        confirmText="Yes, Sign Out"
        cancelText="Stay Logged In"
        onConfirm={confirmSignOut}
        onCancel={() => setShowSignoutConfirm(false)}
      />
    </>
  );
};

export default AdminSidebar;