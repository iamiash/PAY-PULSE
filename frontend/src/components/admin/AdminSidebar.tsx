import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Gauge,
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
  Tags,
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

type AdminNavSection = {
  label: string;
  items: AdminNavItem[];
};

const getInitials = (name?: string, fallback?: string) => {
  const source = String(name || fallback || 'Admin').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
};

const itemClass = (isExpanded: boolean, active: boolean) =>
  `group relative flex items-center rounded-xl transition-all duration-200 animate-in fade-in slide-in-from-left-3 duration-300 ${
    isExpanded ? 'gap-2.5 px-2.5 py-2' : 'mx-auto h-9 w-9 justify-center px-0 py-0'
  } ${
    active
      ? 'bg-gradient-to-r from-[#0E9384]/90 to-[#4FC1B7]/75 text-white shadow-[0_6px_18px_rgba(14,147,132,0.35)]'
      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
  }`;

const tileClass = (active: boolean) =>
  `grid h-7 w-7 shrink-0 place-items-center rounded-lg border transition-all duration-200 ${
    active
      ? 'border-white/30 bg-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
      : 'border-white/10 bg-white/[0.05] group-hover:border-[#69DDC9]/45 group-hover:text-[#7FE7D9]'
  }`;

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ isExpanded, onToggleExpand }) => {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false);

  const adminName = user?.full_name || 'PAY-PULSE Admin';
  const adminId = user?.user_id || user?.email || 'ADM-ROOT';
  const roleLabel = String(user?.role || 'ADMIN').replace('_', ' ');

  const sections: AdminNavSection[] = useMemo(
    () => [
      {
        label: 'Overview',
        items: [
          { name: 'Dashboard', path: '/admin/dashboard', icon: Gauge },
          { name: 'System Health', path: '/admin/system-health', icon: Activity },
        ],
      },
      {
        label: 'Management',
        items: [
          { name: 'Users', path: '/admin/users', icon: Users },
          { name: 'Subscriptions', path: '/admin/subscriptions', icon: CreditCard },
          { name: 'Categories', path: '/admin/categories', icon: Tags },
          { name: 'Wallet', path: '/admin/wallet', icon: Wallet },
          { name: 'Broadcasts', path: '/admin/broadcasts', icon: Megaphone },
        ],
      },
      {
        label: 'Governance',
        items: [
          { name: 'Security', path: '/admin/security', icon: ShieldAlert },
          { name: 'Audit Logs', path: '/admin/audit-logs', icon: FileText },
        ],
      },
      {
        label: 'System',
        items: [
          { name: 'Settings', path: '/admin/settings', icon: Settings },
          { name: 'Admin Profile', path: '/admin/profile', icon: UserIcon },
        ],
      },
    ],
    [],
  );

  const isActive = (path: string) => pathname === path || pathname.startsWith(`${path}/`);

  const requestSignOut = () => {
    setShowSignoutConfirm(true);
  };

  const confirmSignOut = () => {
    setShowSignoutConfirm(false);
    logout();
    navigate('/login', { replace: true });
  };

  let itemIndex = 0;
  const renderItem = (item: AdminNavItem) => {
    const Icon = item.icon;
    const active = isActive(item.path);
    const delay = `${(itemIndex++ % 12) * 30}ms`;
    return (
      <Link
        key={item.path}
        to={item.path}
        title={!isExpanded ? item.name : undefined}
        aria-label={item.name}
        aria-current={active ? 'page' : undefined}
        className={itemClass(isExpanded, active)}
        style={{ animationDelay: delay }}
      >
        <span className={tileClass(active)}>
          <Icon className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
        </span>
        {isExpanded && (
          <span className="truncate text-[12px] font-semibold tracking-wide">{item.name}</span>
        )}
        {active && (
          <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]" />
        )}
      </Link>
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
          {/* Brand header */}
          <div className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-white/10 bg-ink-950/95 px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-2 overflow-hidden">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-[#69DDC9]/40 bg-gradient-to-br from-[#0E9384]/50 to-[#69DDC9]/25 shadow-[0_0_14px_rgba(105,221,201,0.25)]">
                <PulseMark size={16} />
              </span>
              {isExpanded && (
                <div className="min-w-0 leading-none">
                  <span className="block truncate text-[13px] font-extrabold tracking-tight text-white">
                    PAY-
                    <span className="bg-gradient-to-r from-[#7FE7D9] to-[#69DDC9] bg-clip-text text-transparent">
                      PULSE
                    </span>
                    <span className="ml-1 text-[10px] font-bold text-slate-400">Admin</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-400">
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

          {/* Grouped navigation */}
          <nav className="flex flex-col gap-4 p-2 pt-3" aria-label="Admin menu">
            {sections.map((section) => (
              <div key={section.label}>
                {isExpanded && (
                  <p className="mb-1.5 px-2.5 text-[9px] font-bold uppercase tracking-[0.22em] text-slate-500">
                    {section.label}
                  </p>
                )}
                <div className="space-y-1">{section.items.map(renderItem)}</div>
              </div>
            ))}

            <button
              onClick={requestSignOut}
              title={!isExpanded ? 'Sign Out' : undefined}
              aria-label="Sign Out"
              type="button"
              className={`group relative flex animate-in fade-in slide-in-from-left-3 duration-300 items-center rounded-xl transition-all ${
                isExpanded
                  ? 'gap-2.5 px-2.5 py-2 text-left text-[12px] font-semibold text-rose-400 hover:bg-rose-950/50 hover:text-rose-200'
                  : 'mx-auto h-9 w-9 justify-center px-0 text-rose-400 hover:bg-rose-950/50'
              }`}
              style={{ animationDelay: '360ms' }}
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-rose-400/20 bg-rose-500/10 transition-all group-hover:border-rose-400/40 group-hover:bg-rose-500/20">
                <LogOut className="h-4 w-4" />
              </span>
              {isExpanded && <span className="truncate">Sign Out</span>}
            </button>
          </nav>
        </div>

        {/* Admin identity card */}
        <div className="border-t border-white/10 bg-ink-950/90 p-2">
          <div
            className={`rounded-xl border border-white/10 bg-white/[0.04] ${
              isExpanded ? 'p-2.5' : 'flex justify-center p-1.5'
            }`}
            title={`${adminName} — ${roleLabel}`}
          >
            <div className={`flex items-center ${isExpanded ? 'gap-2.5' : ''}`}>
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#3EB5A9] to-[#4FC1B7] text-[11px] font-bold text-white shadow-[0_4px_12px_rgba(14,147,132,0.4)]">
                {getInitials(adminName, adminId)}
              </div>
              {isExpanded && (
                <div className="min-w-0">
                  <p className="truncate text-[11.5px] font-bold text-white">{adminName}</p>
                  <p className="truncate text-[9.5px] font-semibold text-[#7FE7D9]">{adminId}</p>
                </div>
              )}
            </div>
            {isExpanded && (
              <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-400/15 bg-emerald-400/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                {roleLabel === 'SUPER ADMIN' ? <Crown className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
                {roleLabel}
              </div>
            )}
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
