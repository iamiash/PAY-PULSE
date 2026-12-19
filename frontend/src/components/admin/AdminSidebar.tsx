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
  ChevronUp,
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

/** Section accents: teal overview, violet management, amber governance. */
type Accent = 'teal' | 'violet' | 'amber';

type AdminNavSection = {
  label: string;
  accent: Accent;
  items: AdminNavItem[];
};

const ACCENT: Record<
  Accent,
  {
    active: string; ring: string; tile: string; icon: string;
    hoverTile: string; edge: string; dash: string;
    hex: string; grad: string;
  }
> = {
  teal: {
    active: 'bg-gradient-to-r from-[#0E9384] to-[#4FC1B7] text-white shadow-[0_6px_16px_rgba(14,147,132,0.4)]',
    ring: 'hover:shadow-[0_0_0_1.5px_rgba(105,221,201,0.35)]',
    tile: 'border-[#4FC1B7]/25 bg-[#4FC1B7]/10 text-[#7FE7D9]',
    icon: 'group-hover:text-[#8AEADB]',
    hoverTile: 'group-hover:border-[#4FC1B7]/55 group-hover:bg-[#4FC1B7]/16',
    edge: 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]',
    dash: 'bg-[#4FC1B7]',
    hex: '#0E9384',
    grad: 'linear-gradient(90deg, #0E9384 0%, #4FC1B7 100%)',
  },
  violet: {
    active: 'bg-gradient-to-r from-[#7C3AED] to-[#A78BFA] text-white shadow-[0_6px_16px_rgba(124,58,237,0.4)]',
    ring: 'hover:shadow-[0_0_0_1.5px_rgba(167,139,250,0.4)]',
    tile: 'border-[#A78BFA]/25 bg-[#A78BFA]/10 text-[#C4B5FD]',
    icon: 'group-hover:text-[#DDD6FE]',
    hoverTile: 'group-hover:border-[#A78BFA]/55 group-hover:bg-[#A78BFA]/16',
    edge: 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]',
    dash: 'bg-[#A78BFA]',
    hex: '#7C3AED',
    grad: 'linear-gradient(90deg, #7C3AED 0%, #A78BFA 100%)',
  },
  amber: {
    active: 'bg-gradient-to-r from-[#D97706] to-[#FBBF24] text-white shadow-[0_6px_16px_rgba(217,119,6,0.4)]',
    ring: 'hover:shadow-[0_0_0_1.5px_rgba(251,191,36,0.4)]',
    tile: 'border-[#FBBF24]/25 bg-[#FBBF24]/10 text-[#FDE68A]',
    icon: 'group-hover:text-[#FEF3C7]',
    hoverTile: 'group-hover:border-[#FBBF24]/55 group-hover:bg-[#FBBF24]/16',
    edge: 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]',
    dash: 'bg-[#FBBF24]',
    hex: '#D97706',
    grad: 'linear-gradient(90deg, #D97706 0%, #FBBF24 100%)',
  },
};

const getInitials = (name?: string, fallback?: string) => {
  const source = String(name || fallback || 'Admin').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
};

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ isExpanded, onToggleExpand }) => {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  const adminName = user?.full_name || 'PAY-PULSE Admin';
  const adminId = user?.user_id || user?.email || 'ADM-ROOT';
  const roleLabel = String(user?.role || 'ADMIN').replace('_', ' ');

  const sections: AdminNavSection[] = useMemo(
    () => [
      {
        label: 'Overview',
        accent: 'teal',
        items: [
          { name: 'Dashboard', path: '/admin/dashboard', icon: Gauge },
          { name: 'System Health', path: '/admin/system-health', icon: Activity },
        ],
      },
      {
        label: 'Management',
        accent: 'violet',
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
        accent: 'amber',
        items: [
          { name: 'Security', path: '/admin/security', icon: ShieldAlert },
          { name: 'Audit Logs', path: '/admin/audit-logs', icon: FileText },
        ],
      },
    ],
    [],
  );

  const isActive = (path: string) => pathname === path || pathname.startsWith(`${path}/`);

  const requestSignOut = () => {
    setShowMenu(false);
    setShowSignoutConfirm(true);
  };

  const confirmSignOut = () => {
    setShowSignoutConfirm(false);
    logout();
    navigate('/login', { replace: true });
  };

  let itemIndex = 0;
  const renderItem = (item: AdminNavItem, accent: Accent) => {
    const Icon = item.icon;
    const active = isActive(item.path);
    const a = ACCENT[accent];
    const delay = `${(itemIndex++ % 12) * 30}ms`;
    if (active) {
      /* Selected = reference language: white icon chip, then the word on a
         coloured slant body — one colour per section. */
      return (
        <Link
          key={item.path}
          to={item.path}
          title={!isExpanded ? item.name : undefined}
          aria-label={item.name}
          aria-current="page"
          className={`slant-row group relative animate-in fade-in slide-in-from-left-3 duration-300 ${
            isExpanded ? '' : 'mx-auto h-9 w-9 justify-center'
          }`}
          style={
            {
              '--slant': a.hex,
              '--slant-body': a.grad,
              '--halo': a.hex === '#0E9384' ? 'rgba(105,221,201,0.45)'
                : a.hex === '#7C3AED' ? 'rgba(167,139,250,0.45)' : 'rgba(251,191,36,0.45)',
              animationDelay: delay,
            } as React.CSSProperties
          }
        >
          <span className="slant-row__ico">
            <Icon className="h-4 w-4" />
          </span>
          {isExpanded && <span className="slant-row__body">{item.name}</span>}
          <span className={`absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full ${a.edge}`} />
        </Link>
      );
    }
    return (
      <Link
        key={item.path}
        to={item.path}
        title={!isExpanded ? item.name : undefined}
        aria-label={item.name}
        className={`group relative flex animate-in fade-in slide-in-from-left-3 duration-300 items-center rounded-xl text-slate-300 transition-all duration-200 hover:bg-white/[0.05] hover:text-white ${a.ring} ${
          isExpanded ? 'gap-2.5 px-2.5 py-[7px]' : 'mx-auto h-9 w-9 justify-center p-0'
        }`}
        style={{ animationDelay: delay }}
      >
        <span
          className={`grid shrink-0 place-items-center rounded-[10px] border transition-all duration-200 ${a.tile} ${a.hoverTile} ${
            isExpanded ? 'h-8 w-8' : 'h-7 w-7'
          }`}
        >
          <Icon className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
        </span>
        {isExpanded && (
          <span className="truncate text-[12px] font-semibold tracking-[0.04em]">{item.name}</span>
        )}
      </Link>
    );
  };

  return (
    <>
      <aside
        className={`fixed bottom-0 left-0 top-0 z-40 flex flex-col justify-between overflow-hidden border-r border-white/10 bg-ink-950/95 shadow-[4px_0_28px_rgba(0,0,0,0.55)] backdrop-blur-2xl transition-all duration-300 ${
          isExpanded ? 'w-52' : 'w-12'
        }`}
        aria-label="PAY-PULSE admin navigation"
      >
        {/* Brand header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-ink-950/95 px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <span style={{ clipPath: 'polygon(5px 0, 100% 0, calc(100% - 5px) 100%, 0 100%)' }} className="grid h-8 w-8 shrink-0 place-items-center bg-white text-[#0E9384] shadow-[0_4px_14px_rgba(105,221,201,0.35)]">
              <PulseMark size={16} />
            </span>
            {isExpanded && (
              <div className="min-w-0 leading-none">
                <span className="block truncate text-[13px] font-extrabold tracking-[0.03em] text-white">
                  PAY-
                  <span className="bg-gradient-to-r from-[#7FE7D9] to-[#69DDC9] bg-clip-text text-transparent">
                    PULSE
                  </span>
                  <span className="ml-1 text-[10px] font-bold text-slate-400">Admin</span>
                </span>
                <span className="mt-1 block truncate text-[8px] font-semibold uppercase tracking-[0.155em] text-slate-400">
                  Control Center
                </span>
              </div>
            )}
          </div>

          <button
            onClick={onToggleExpand}
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-white/12 bg-white/[0.05] text-slate-400 transition hover:border-[#69DDC9]/55 hover:text-[#7FE7D9] hover:shadow-[0_0_0_1.5px_rgba(105,221,201,0.3)] active:translate-y-[1px] ${
              isExpanded ? '' : 'mx-auto'
            }`}
            title={isExpanded ? 'Collapse menu' : 'Expand menu'}
            aria-label={isExpanded ? 'Collapse menu' : 'Expand menu'}
            type="button"
          >
            <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {/* Navigation — fits top to bottom, no scrolling needed */}
        <nav className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-2 pb-2 pt-3.5 custom-scrollbar" aria-label="Admin menu">
          {sections.map((section) => (
            <div key={section.label}>
              {isExpanded && (
                <p className="mb-2 flex items-center gap-1.5 px-2 text-[9px] font-semibold uppercase tracking-[0.155em] text-slate-400">
                  <span className={`h-[2px] w-2.5 rounded-full ${ACCENT[section.accent].dash}`} />
                  {section.label}
                </p>
              )}
              <div className="space-y-1">{section.items.map((item) => renderItem(item, section.accent))}</div>
            </div>
          ))}
        </nav>

        {/* Identity — account actions live in this popup only */}
        <div className="relative shrink-0 border-t border-white/10 bg-ink-950/90 p-2">
          <button
            onClick={() => setShowMenu((previous) => !previous)}
            aria-label="Open admin menu"
            aria-expanded={showMenu}
            title={`${adminName} — ${roleLabel}`}
            type="button"
            className={`group flex w-full items-center rounded-xl border border-white/10 bg-white/[0.04] transition-all hover:border-[#69DDC9]/45 hover:bg-white/[0.07] hover:shadow-[0_0_0_1.5px_rgba(105,221,201,0.25)] ${
              isExpanded ? 'gap-2.5 p-2 text-left' : 'justify-center p-1.5'
            }`}
          >
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-[11px] font-bold text-[#0E9384] shadow-[0_4px_12px_rgba(105,221,201,0.45)]">
              {getInitials(adminName, adminId)}
            </div>
            {isExpanded && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-semibold tracking-[0.03em] text-white">{adminName}</p>
                  <p className="mt-0.5 truncate text-[9.5px] font-medium text-[#7FE7D9]">{roleLabel}</p>
                </div>
                <ChevronUp
                  className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-[#7FE7D9] ${
                    showMenu ? '' : 'rotate-180'
                  }`}
                />
              </>
            )}
          </button>

          {showMenu && (
            <div
              className={`absolute bottom-14 z-[70] w-56 rounded-2xl border border-white/12 bg-[#0A1017] p-2 text-white shadow-[0_24px_70px_rgba(0,0,0,0.7)] animate-in fade-in zoom-in-95 duration-150 ${
                isExpanded ? 'left-2' : 'left-11'
              }`}
            >
              <div className="mb-1 rounded-xl border border-white/10 bg-white/[0.04] p-2">
                <div className="flex items-center gap-2">
                  {roleLabel === 'SUPER ADMIN' ? (
                    <Crown className="h-4 w-4 text-amber-300" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-semibold text-white">{adminName}</p>
                    <p className="truncate text-[9px] font-medium text-slate-300">{roleLabel} · Secure session</p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  setShowMenu(false);
                  navigate('/admin/profile');
                }}
                type="button"
                className="slant-row mt-1"
                style={{ '--slant': '#0E9384', '--slant-body': 'linear-gradient(90deg, #0E9384 0%, #4FC1B7 100%)' } as React.CSSProperties}
              >
                <span className="slant-row__ico">
                  <UserIcon />
                </span>
                <span className="slant-row__body">Admin Profile</span>
              </button>

              <button
                onClick={() => {
                  setShowMenu(false);
                  navigate('/admin/settings');
                }}
                type="button"
                className="slant-row mt-1"
                style={{ '--slant': '#7C3AED', '--slant-body': 'linear-gradient(90deg, #7C3AED 0%, #A78BFA 100%)' } as React.CSSProperties}
              >
                <span className="slant-row__ico">
                  <Settings />
                </span>
                <span className="slant-row__body">Admin Settings</span>
              </button>

              <button
                onClick={requestSignOut}
                type="button"
                className="slant-row mt-1"
                style={{
                  '--slant': '#E11D48',
                  '--slant-body': 'linear-gradient(90deg, #F03040 0%, #E11D48 100%)',
                  '--halo': 'rgba(240, 48, 64, 0.5)',
                } as React.CSSProperties}
              >
                <span className="slant-row__ico">
                  <LogOut />
                </span>
                <span className="slant-row__body">Sign Out</span>
              </button>
            </div>
          )}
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
