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

/** Each section carries its own accent — teal for overview, violet for manage. */
type Accent = 'teal' | 'violet';

type NavSection = {
  label: string;
  accent: Accent;
  items: NavItem[];
};

const ACCENT: Record<
  Accent,
  { active: string; ring: string; tile: string; icon: string; hoverTile: string; edge: string }
> = {
  teal: {
    active: 'bg-gradient-to-r from-[#0E9384] to-[#4FC1B7] text-white shadow-[0_6px_16px_rgba(14,147,132,0.4)]',
    ring: 'hover:shadow-[0_0_0_1.5px_rgba(105,221,201,0.35)]',
    tile: 'border-[#4FC1B7]/25 bg-[#4FC1B7]/10 text-[#7FE7D9]',
    icon: 'group-hover:text-[#8AEADB]',
    hoverTile: 'group-hover:border-[#4FC1B7]/55 group-hover:bg-[#4FC1B7]/16',
    edge: 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]',
  },
  violet: {
    active: 'bg-gradient-to-r from-[#7C3AED] to-[#A78BFA] text-white shadow-[0_6px_16px_rgba(124,58,237,0.4)]',
    ring: 'hover:shadow-[0_0_0_1.5px_rgba(167,139,250,0.4)]',
    tile: 'border-[#A78BFA]/25 bg-[#A78BFA]/10 text-[#C4B5FD]',
    icon: 'group-hover:text-[#DDD6FE]',
    hoverTile: 'group-hover:border-[#A78BFA]/55 group-hover:bg-[#A78BFA]/16',
    edge: 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]',
  },
};

const getInitials = (name?: string, fallback?: string) => {
  const source = String(name || fallback || 'User').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
};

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
        accent: 'teal',
        items: [
          { title: 'Dashboard', path: '/dashboard', icon: Gauge },
          { title: 'Analytics', path: '/analytics', icon: TrendingUp },
          { title: 'Reports', path: '/reports', icon: FileText },
        ],
      },
      {
        label: 'Manage',
        accent: 'violet',
        items: [
          { title: 'Subscriptions', path: '/subscriptions', icon: CreditCard },
          { title: 'Wallet', path: '/wallet', icon: Wallet },
          { title: 'Budgets', path: '/budgets', icon: Target },
          { title: 'Renewals', path: '/renewals', icon: RefreshCw },
          { title: 'Categories', path: '/categories', icon: Tags },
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

  let itemIndex = 0;
  const renderItem = (item: NavItem, accent: Accent) => {
    const Icon = item.icon;
    const active = isActive(item.path);
    const a = ACCENT[accent];
    const delay = `${(itemIndex++ % 10) * 30}ms`;
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={handleNavClick}
        title={!isExpanded ? item.title : undefined}
        aria-label={item.title}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex animate-in fade-in slide-in-from-left-3 duration-300 items-center rounded-xl transition-all duration-200 ${
          isExpanded ? 'gap-2.5 px-2.5 py-[7px]' : 'mx-auto h-9 w-9 justify-center p-0'
        } ${active ? a.active : `text-slate-300 hover:bg-white/[0.05] hover:text-white ${a.ring}`}`}
        style={{ animationDelay: delay }}
      >
        <span
          className={`grid shrink-0 place-items-center rounded-[10px] border transition-all duration-200 ${
            isExpanded ? 'h-8 w-8' : 'h-7 w-7'
          } ${
            active
              ? 'border-white/30 bg-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
              : `${a.tile} ${a.hoverTile}`
          }`}
        >
          <Icon className={`h-4 w-4 transition-transform duration-200 group-hover:scale-110 ${active ? '' : a.icon}`} />
        </span>
        {isExpanded && (
          <span className="truncate text-[12px] font-semibold tracking-[0.04em]">{item.title}</span>
        )}
        {active && (
          <span className={`absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full ${a.edge}`} />
        )}
      </Link>
    );
  };

  return (
    <>
      <aside
        className={`fixed left-0 top-0 z-40 flex h-screen flex-col justify-between overflow-hidden border-r border-white/10 bg-ink-950/95 shadow-[6px_0_28px_rgba(0,0,0,0.55)] backdrop-blur-2xl transition-all duration-300 ${
          isExpanded ? 'w-52' : 'w-12'
        }`}
        aria-label="PAY-PULSE main navigation"
      >
        {/* Brand header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-ink-950/95 px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          {isExpanded && (
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-[#69DDC9]/40 bg-gradient-to-br from-[#0E9384]/55 to-[#69DDC9]/30 shadow-[0_0_16px_rgba(105,221,201,0.3)]">
                <PulseMark size={16} />
              </span>
              <div className="min-w-0 leading-none">
                <span className="block truncate text-[13px] font-extrabold tracking-[0.03em] text-white">
                  PAY-
                  <span className="bg-gradient-to-r from-[#7FE7D9] to-[#69DDC9] bg-clip-text text-transparent">
                    PULSE
                  </span>
                </span>
                <span className="mt-1 block truncate text-[8px] font-semibold uppercase tracking-[0.155em] text-slate-400">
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
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-white/12 bg-white/[0.05] text-slate-400 transition-all hover:border-[#69DDC9]/55 hover:text-[#7FE7D9] hover:shadow-[0_0_0_1.5px_rgba(105,221,201,0.3)] active:translate-y-[1px] ${
              isExpanded ? '' : 'mx-auto'
            }`}
          >
            <Menu className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Navigation — fits top to bottom, no scrolling needed */}
        <nav className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-2 pb-2 pt-3.5 custom-scrollbar" aria-label="Primary menu">
          {sections.map((section) => (
            <div key={section.label}>
              {isExpanded && (
                <p className="mb-2 flex items-center gap-1.5 px-2 text-[9px] font-semibold uppercase tracking-[0.155em] text-slate-400">
                  <span
                    className={`h-[2px] w-2.5 rounded-full ${
                      section.accent === 'teal' ? 'bg-[#4FC1B7]' : 'bg-[#A78BFA]'
                    }`}
                  />
                  {section.label}
                </p>
              )}
              <div className="space-y-1">{section.items.map((item) => renderItem(item, section.accent))}</div>
            </div>
          ))}
        </nav>

        {/* Profile — account actions live in this popup only */}
        <div className="relative shrink-0 border-t border-white/10 bg-ink-950/90 p-2">
          <button
            onClick={() => setShowProfileMenu((previous) => !previous)}
            title={profileTitle}
            aria-label="Open profile menu"
            aria-expanded={showProfileMenu}
            type="button"
            className={`group flex w-full items-center rounded-xl border border-white/10 bg-white/[0.04] transition-all hover:border-[#69DDC9]/45 hover:bg-white/[0.07] hover:shadow-[0_0_0_1.5px_rgba(105,221,201,0.25)] ${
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
                  <p className="truncate text-[11.5px] font-semibold tracking-[0.03em] text-white">{displayName}</p>
                  <p className="mt-0.5 truncate text-[9.5px] font-medium text-[#7FE7D9]">{displayId}</p>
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
              className={`absolute bottom-14 z-50 w-56 rounded-2xl border border-white/12 bg-ink-950/97 p-2 text-white shadow-[0_24px_70px_rgba(0,0,0,0.7)] animate-in fade-in zoom-in-95 duration-150 ${
                isExpanded ? 'left-2' : 'left-11'
              }`}
            >
              <div className="mb-1 rounded-xl border border-white/10 bg-white/[0.04] p-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-semibold text-white">{displayName}</p>
                    <p className="truncate text-[9px] font-medium text-slate-300">Secure session active</p>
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
                className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-400 transition hover:bg-rose-950/40 hover:text-rose-200 hover:shadow-[0_0_0_1.5px_rgba(251,113,133,0.3)]"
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
        onCancel={() => setShowSignoutConfirm(false)}
      />
    </>
  );
};

export default Sidebar;
