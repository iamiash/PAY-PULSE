import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Gauge,
  CreditCard,
  Wallet,
  FileText,
  TrendingUp,
  Menu,
  LogOut,
  Settings,
  RefreshCw,
  Tags,
  Target,
  User as UserIcon,
  ShieldCheck,
  ChevronUp,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ConfirmModal } from './ConfirmModal';
import { PulseMark } from '../auth/PulseMark';

interface SidebarProps {
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onResetSelectedSub?: () => void;
}

type NavItem = {
  title: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const getInitials = (name?: string, fallback?: string) => {
  const source = String(name || fallback || 'User').trim();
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

export const Sidebar: React.FC<SidebarProps> = ({
  isExpanded: externalExpanded,
  onToggleExpand,
  onResetSelectedSub,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const isExpanded = externalExpanded !== undefined ? externalExpanded : internalExpanded;

  const displayName = user?.full_name || 'PAY-PULSE User';
  const displayId = user?.user_id || user?.email || 'PP-USER';
  const profileTitle = user ? `${displayName} (${user.email || user.user_id || 'PAY-PULSE'})` : 'Profile';

  const sections: NavSection[] = useMemo(
    () => [
      {
        label: 'Overview',
        items: [
          { title: 'Dashboard', path: '/dashboard', icon: Gauge },
          { title: 'Analytics', path: '/analytics', icon: TrendingUp },
          { title: 'Reports', path: '/reports', icon: FileText },
        ],
      },
      {
        label: 'Manage',
        items: [
          { title: 'Subscriptions', path: '/subscriptions', icon: CreditCard },
          { title: 'Wallet', path: '/wallet', icon: Wallet },
          { title: 'Budgets', path: '/budgets', icon: Target },
          { title: 'Renewals', path: '/renewals', icon: RefreshCw },
          { title: 'Categories', path: '/categories', icon: Tags },
        ],
      },
      {
        label: 'Account',
        items: [
          { title: 'Settings', path: '/settings', icon: Settings },
          { title: 'Profile', path: '/profile', icon: UserIcon },
        ],
      },
    ],
    [],
  );

  const isActive = (path: string) => pathname === path || pathname.startsWith(`${path}/`);

  const handleToggle = () => {
    if (onToggleExpand) {
      onToggleExpand();
      return;
    }
    setInternalExpanded((previous) => !previous);
  };

  const handleNavClick = () => {
    setShowProfileMenu(false);
    if (onResetSelectedSub) onResetSelectedSub();
  };

  const requestSignOut = () => {
    setShowProfileMenu(false);
    setShowSignoutConfirm(true);
  };

  const confirmSignOut = () => {
    setShowSignoutConfirm(false);
    setShowProfileMenu(false);
    logout();
    navigate('/login', { replace: true });
  };

  const cancelSignOut = () => {
    setShowSignoutConfirm(false);
  };

  let itemIndex = 0;
  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = isActive(item.path);
    const delay = `${(itemIndex++ % 10) * 30}ms`;
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={handleNavClick}
        title={!isExpanded ? item.title : undefined}
        aria-label={item.title}
        aria-current={active ? 'page' : undefined}
        className={itemClass(isExpanded, active)}
        style={{ animationDelay: delay }}
      >
        <span className={tileClass(active)}>
          <Icon className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
        </span>
        {isExpanded && (
          <span className="truncate text-[12px] font-semibold tracking-wide">{item.title}</span>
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
        className={`fixed left-0 top-0 z-40 flex h-screen flex-col justify-between border-r border-white/10 bg-ink-950/95 shadow-[6px_0_28px_rgba(0,0,0,0.55)] backdrop-blur-2xl transition-all duration-300 ${
          isExpanded ? 'w-52' : 'w-12'
        }`}
        aria-label="PAY-PULSE main navigation"
      >
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
          {/* Brand header */}
          <div className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-white/10 bg-ink-950/95 px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl">
            {isExpanded && (
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-[#69DDC9]/40 bg-gradient-to-br from-[#0E9384]/50 to-[#69DDC9]/25 shadow-[0_0_14px_rgba(105,221,201,0.25)]">
                  <PulseMark size={16} />
                </span>
                <div className="min-w-0 leading-none">
                  <span className="block truncate text-[13px] font-extrabold tracking-tight text-white">
                    PAY-
                    <span className="bg-gradient-to-r from-[#7FE7D9] to-[#69DDC9] bg-clip-text text-transparent">
                      PULSE
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                    User Workspace
                  </span>
                </div>
              </div>
            )}

            <button
              onClick={handleToggle}
              title={isExpanded ? 'Collapse menu' : 'Expand menu'}
              aria-label={isExpanded ? 'Collapse menu' : 'Expand menu'}
              type="button"
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/12 bg-white/[0.04] text-slate-400 transition-all hover:border-[#69DDC9]/50 hover:text-[#7FE7D9] hover:shadow-[0_0_16px_rgba(105,221,201,0.2)] active:translate-y-[1px] ${
                isExpanded ? '' : 'mx-auto'
              }`}
            >
              <Menu className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Grouped navigation */}
          <nav className="flex flex-col gap-4 p-2 pt-3" aria-label="Primary menu">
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
              style={{ animationDelay: '300ms' }}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg border transition-all ${
                  isExpanded
                    ? 'border-rose-400/20 bg-rose-500/10 group-hover:border-rose-400/40 group-hover:bg-rose-500/20'
                    : 'border-rose-400/20 bg-rose-500/10'
                }`}
              >
                <LogOut className="h-4 w-4" />
              </span>
              {isExpanded && <span className="truncate">Sign Out</span>}
            </button>
          </nav>
        </div>

        {/* User card */}
        <div className="relative border-t border-white/10 bg-ink-950/90 p-2">
          <button
            onClick={() => setShowProfileMenu((previous) => !previous)}
            title={profileTitle}
            aria-label="Open profile menu"
            aria-expanded={showProfileMenu}
            type="button"
            className={`group flex w-full items-center rounded-xl border border-white/10 bg-white/[0.04] transition-all hover:border-[#69DDC9]/40 hover:bg-white/[0.07] ${
              isExpanded ? 'gap-2.5 p-2 text-left' : 'justify-center p-1.5'
            }`}
          >
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt="Avatar"
                className="h-8 w-8 shrink-0 rounded-full border border-white/25 object-cover shadow-md"
              />
            ) : (
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#3EB5A9] to-[#4FC1B7] text-[11px] font-bold text-white shadow-[0_4px_12px_rgba(14,147,132,0.4)]">
                {getInitials(displayName, displayId)}
              </div>
            )}

            {isExpanded && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-bold text-white">{displayName}</p>
                  <p className="truncate text-[9.5px] font-semibold text-[#7FE7D9]">{displayId}</p>
                </div>
                <ChevronUp
                  className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-[#7FE7D9] ${
                    showProfileMenu ? '' : 'rotate-180'
                  }`}
                />
              </>
            )}
          </button>

          {showProfileMenu && (
            <div
              className={`absolute bottom-14 z-50 w-56 rounded-2xl border border-white/12 bg-ink-950/97 p-2 text-white shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-150 ${
                isExpanded ? 'left-2' : 'left-11'
              }`}
            >
              <div className="mb-1 rounded-xl border border-white/10 bg-white/[0.04] p-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-bold text-white">{displayName}</p>
                    <p className="truncate text-[9px] font-semibold text-slate-300">Secure session active</p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  handleNavClick();
                  navigate('/profile');
                }}
                type="button"
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] hover:text-[#7FE7D9]"
              >
                <UserIcon className="h-3.5 w-3.5 text-[#8AEADB]" />
                View Profile
              </button>

              <button
                onClick={() => {
                  handleNavClick();
                  navigate('/settings');
                }}
                type="button"
                className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] hover:text-[#7FE7D9]"
              >
                <Settings className="h-3.5 w-3.5 text-[#8AEADB]" />
                Account Settings
              </button>

              <button
                onClick={requestSignOut}
                type="button"
                className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-400 transition hover:bg-rose-950/40 hover:text-rose-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </aside>

      <ConfirmModal
        isOpen={showSignoutConfirm}
        title="Sign Out of PAY-PULSE?"
        message="Are you sure you want to end this secure session and return to the sign in page? Any unsaved changes on the current page may be lost."
        confirmText="Yes, Sign Out"
        cancelText="Stay Logged In"
        onConfirm={confirmSignOut}
        onCancel={cancelSignOut}
      />
    </>
  );
};

export default Sidebar;
