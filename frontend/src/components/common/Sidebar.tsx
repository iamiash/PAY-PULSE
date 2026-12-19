import React, { useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  CreditCard,
  Wallet,
  FileText,
  BarChart3,
  Menu,
  LogOut,
  Settings,
  RefreshCw,
  Layers,
  Target,
  User as UserIcon,
  ShieldCheck,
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

const getInitials = (name?: string, fallback?: string) => {
  const source = String(name || fallback || 'User').trim();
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

  const isExpanded = externalExpanded !== undefined ? externalExpanded : internalExpanded;

  const displayName = user?.full_name || 'PAY-PULSE User';
  const displayId = user?.user_id || user?.email || 'PP-USER';
  const profileTitle = user ? `${displayName} (${user.email || user.user_id || 'PAY-PULSE'})` : 'Profile';

  const primaryNavItems: NavItem[] = useMemo(
    () => [
      { title: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
      { title: 'Subscriptions', path: '/subscriptions', icon: CreditCard },
      { title: 'Wallet', path: '/wallet', icon: Wallet },
      { title: 'Budgets', path: '/budgets', icon: Target },
      { title: 'Analytics', path: '/analytics', icon: BarChart3 },
      { title: 'Reports', path: '/reports', icon: FileText },
      { title: 'Renewals', path: '/renewals', icon: RefreshCw },
      { title: 'Categories', path: '/categories', icon: Layers },
    ],
    [],
  );

  const lowerNavItems: NavItem[] = useMemo(
    () => [
      { title: 'Settings', path: '/settings', icon: Settings },
      { title: 'Profile', path: '/profile', icon: UserIcon },
    ],
    [],
  );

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

  return (
    <>
      <aside
        className={`fixed left-0 top-0 z-40 flex h-screen flex-col justify-between border-r border-white/10 bg-ink-950/95 shadow-[6px_0_28px_rgba(0,0,0,0.55)] backdrop-blur-2xl transition-all duration-300 ${
          isExpanded ? 'w-52' : 'w-12'
        }`}
        aria-label="PAY-PULSE main navigation"
      >
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
          <div className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-white/10 bg-ink-950/95 px-2 backdrop-blur-xl">
            {isExpanded && (
              <div className="flex min-w-0 items-center gap-2 pl-1">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-[#8AEADB]/40 bg-gradient-to-br from-[#0E9384]/40 to-[#69DDC9]/20 text-[#8AEADB] shadow-md">
                  <PulseMark size={15} />
                </span>
                <div className="min-w-0">
                  <span className="block truncate text-[13px] font-extrabold tracking-tight text-white">
                    PAY-<span className="bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] bg-clip-text text-transparent">PULSE</span>
                  </span>
                  <span className="block -mt-0.5 truncate text-[8px] font-semibold uppercase tracking-[0.16em] text-slate-500">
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

          <nav className="flex flex-col gap-1.5 p-1.5 pt-2" aria-label="Primary menu">
            {isExpanded && (
              <p className="my-1 px-2 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">
                Menu
              </p>
            )}

            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={handleNavClick}
                  title={!isExpanded ? item.title : undefined}
                  aria-label={item.title}
                  className={({ isActive }) => navClassName(isExpanded, isActive)}
                >
                  {isExpanded ? (
                    <>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.06]">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="truncate text-[11.5px] font-semibold tracking-wide">{item.title}</span>
                    </>
                  ) : (
                    <Icon className="h-4 w-4 shrink-0" />
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-white/10 bg-ink-950/95">
          <div className="flex flex-col gap-1.5 p-1.5">
            {isExpanded && (
              <p className="mb-0.5 px-2 pt-1 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">
                Account
              </p>
            )}

            {lowerNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={handleNavClick}
                  title={!isExpanded ? item.title : undefined}
                  aria-label={item.title}
                  className={({ isActive }) => navClassName(isExpanded, isActive)}
                >
                  {isExpanded ? (
                    <>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.06]">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="truncate text-[11.5px] font-semibold tracking-wide">{item.title}</span>
                    </>
                  ) : (
                    <Icon className="h-4 w-4 shrink-0" />
                  )}
                </NavLink>
              );
            })}

            <button
              onClick={requestSignOut}
              title={!isExpanded ? 'Sign Out' : undefined}
              aria-label="Sign Out"
              type="button"
              className={`group flex items-center rounded-xl transition-all ${
                isExpanded
                  ? 'w-full gap-2.5 border border-transparent px-2 py-1.5 text-left text-[11.5px] font-semibold text-rose-400 hover:border-rose-400/25 hover:bg-rose-950/40 hover:text-rose-200'
                  : 'mx-auto h-9 w-9 justify-center border border-white/10 bg-white/[0.04] p-0 text-rose-400 hover:border-rose-400/30 hover:bg-rose-950/40'
              }`}
            >
              {isExpanded ? (
                <>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-rose-400/20 bg-rose-500/10">
                    <LogOut className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate">Sign Out</span>
                </>
              ) : (
                <LogOut className="h-4 w-4 shrink-0" />
              )}
            </button>
          </div>

          <div className="relative border-t border-white/10 bg-ink-900/80 p-1.5">
            <button
              onClick={() => setShowProfileMenu((previous) => !previous)}
              title={profileTitle}
              aria-label="Open profile menu"
              type="button"
              className={`flex w-full items-center rounded-xl border border-transparent p-1 text-left transition hover:border-white/12 hover:bg-white/[0.05] ${
                isExpanded ? 'gap-2' : 'justify-center'
              }`}
            >
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt="Avatar"
                  className="h-7 w-7 shrink-0 rounded-full border border-white/25 object-cover shadow-md"
                />
              ) : (
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#3EB5A9] to-[#4FC1B7] text-[10px] font-bold text-white shadow-[0_2px_8px_rgba(14,147,132,0.4)]">
                  {getInitials(displayName, displayId)}
                </div>
              )}

              {isExpanded && (
                <div className="min-w-0 overflow-hidden">
                  <p className="truncate text-[11px] font-bold text-white">{displayName}</p>
                  <p className="truncate text-[9px] font-semibold text-[#7FE7D9]">{displayId}</p>
                </div>
              )}
            </button>

            {showProfileMenu && (
              <div
                className={`absolute bottom-12 z-50 w-56 rounded-2xl border border-white/12 bg-ink-950/97 p-2 text-white shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-150 ${
                  isExpanded ? 'left-2' : 'left-11'
                }`}
              >
                <div className="mb-1 rounded-xl border border-white/10 bg-white/[0.04] p-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-300" />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-black text-white">{displayName}</p>
                      <p className="truncate text-[9px] font-semibold text-slate-400">Secure session active</p>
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