import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Search, Bell, CheckCircle, X, Sparkles, SearchX,
  CreditCard as SubIcon, Wallet as WalletIcon, FileText, CheckCheck,
  RefreshCw, ShieldCheck, UserCheck, Cpu, User, LogOut
} from 'lucide-react';
import { subscriptionApi } from '../../api/subscriptionApi';
import { walletApi } from '../../api/walletApi';
import { useNotifications } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { ConfirmModal } from '../common/ConfirmModal';
import { Subscription, AppSearchResult } from '../../types';

const STATIC_REPORTS = [
  { name: 'Monthly Tax & Expense Report', path: '/reports', subtext: 'PDF & CSV Export' },
  { name: 'Annual Subscription Analytics', path: '/reports', subtext: 'Financial Year Breakdown' },
];

const NOTIF_CATEGORIES: { id: string; label: string; icon: any }[] = [
  { id: 'All', label: 'All', icon: Sparkles },
  { id: 'Renewal', label: 'Renewal', icon: RefreshCw },
  { id: 'Payment', label: 'Payment', icon: SubIcon },
  { id: 'Account', label: 'Account', icon: UserCheck },
  { id: 'Security', label: 'Security', icon: ShieldCheck },
  { id: 'System', label: 'System', icon: Cpu },
];

export const Navbar: React.FC<{ onSelectSubscription?: (sub: Subscription) => void }> = ({ onSelectSubscription }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<AppSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showBellPopover, setShowBellPopover] = useState(false);
  const [showAvatarMenu, setShowAvatarMenu] = useState(false);
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false);
  const [bellPos, setBellPos] = useState<{ top: number; right: number } | null>(null);
  
  const { user, logout } = useAuth();
  const { 
    notifications, 
    unreadCount, 
    selectedCategory, 
    setSelectedCategory, 
    markAsRead, 
    markAllAsRead, 
    refreshNotifications 
  } = useNotifications();
  const navigate = useNavigate();

  const searchRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLDivElement>(null);
  const bellPopRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSuggestions([]);
        setHasSearched(false);
        setSearchQuery('');
        setSearchOpen(false);
      }
      const inBell = bellRef.current?.contains(target) || bellPopRef.current?.contains(target);
      if (!inBell) setShowBellPopover(false);
      if (!avatarRef.current?.contains(target)) setShowAvatarMenu(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowBellPopover(false);
      setShowAvatarMenu(false);
      setSearchOpen(false);
      setSuggestions([]);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleSearchChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchQuery(val);
    setHasSearched(false);

    if (val.trim().length >= 1) {
      const q = val.toLowerCase().trim();
      const results: AppSearchResult[] = [];

      try {
        const subRes = await subscriptionApi.search(val);
        subRes.data.forEach((sub: Subscription) => {
          results.push({
            id: `sub-${sub.id}`,
            name: `${sub.name} Subscription`,
            type: 'subscription',
            path: `/subscriptions/${sub.id}`,
            category: 'Subscription',
            subtext: `${sub.plan_type} • ${sub.currency || '৳'}${sub.cost}`,
            subscription: sub,
          });
        });
      } catch (err) {
        console.error('Subscription search error:', err);
      }

      try {
        const getMobileMethod = (walletApi as any).getMobiles ? (walletApi as any).getMobiles() : (walletApi as any).getMobile();
        const [cardsRes, banksRes, mobilesRes] = await Promise.all([
          walletApi.getCards().catch(() => ({ data: [] })),
          walletApi.getBanks().catch(() => ({ data: [] })),
          getMobileMethod.catch(() => ({ data: [] })),
        ]);

        const cards = cardsRes.data || [];
        const banks = banksRes.data || [];
        const mobiles = mobilesRes.data || [];

        cards.forEach((card: any) => {
          if (card.card_title?.toLowerCase().includes(q) || card.card_type?.toLowerCase().includes(q) || q.includes('card')) {
            results.push({
              id: `card-${card.id}`,
              name: `${card.card_title} Payment Method`,
              type: 'payment_method',
              path: '/wallet',
              category: 'Payment Method',
              subtext: `${card.card_type} • ${card.masked_card_number}`,
            });
          }
        });

        banks.forEach((bank: any) => {
          if (bank.bank_name?.toLowerCase().includes(q) || q.includes('bank')) {
            results.push({
              id: `bank-${bank.id}`,
              name: `${bank.bank_name} Bank Account`,
              type: 'payment_method',
              path: '/wallet',
              category: 'Payment Method',
              subtext: `Branch: ${bank.branch_name} • ${bank.masked_account_number}`,
            });
          }
        });

        mobiles.forEach((mob: any) => {
          if (mob.provider?.toLowerCase().includes(q) || q.includes('bkash') || q.includes('mobile')) {
            results.push({
              id: `mob-${mob.id}`,
              name: `${mob.provider} Mobile Wallet`,
              type: 'payment_method',
              path: '/wallet',
              category: 'Payment Method',
              subtext: mob.mobile_number,
            });
          }
        });
      } catch (err) {
        console.error('Wallet search error:', err);
      }

      STATIC_REPORTS.forEach((rep, idx) => {
        if (rep.name.toLowerCase().includes(q) || q.includes('report')) {
          results.push({
            id: `report-${idx}`,
            name: rep.name,
            type: 'report',
            path: rep.path,
            category: 'Report',
            subtext: rep.subtext,
          });
        }
      });

      setSuggestions(results);
    } else {
      setSuggestions([]);
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSuggestions([]);
    setHasSearched(false);
  };

  const handleSelectResult = (result: AppSearchResult) => {
    if (result.subscription && onSelectSubscription) {
      onSelectSubscription(result.subscription);
    }
    navigate(result.path);
    setSuggestions([]);
    setSearchQuery('');
    setHasSearched(false);
    setSearchOpen(false);
  };

  const handleSearchSubmit = async () => {
    if (!searchQuery.trim()) return;
    setHasSearched(true);

    if (suggestions.length > 0) {
      handleSelectResult(suggestions[0]);
    } else {
      try {
        const res = await subscriptionApi.search(searchQuery);
        if (res.data.length > 0) {
          if (onSelectSubscription) onSelectSubscription(res.data[0]);
          navigate(`/subscriptions/${res.data[0].id}`);
          setSuggestions([]);
          setSearchOpen(false);
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleNotificationClick = (id: number, subscriptionId?: number | null) => {
    markAsRead(id);
    if (subscriptionId) {
      navigate(`/subscriptions/${subscriptionId}`);
    } else {
      navigate('/subscriptions');
    }
    setShowBellPopover(false);
  };

  const handleBellToggle = () => {
    if (!showBellPopover) {
      const rect = bellRef.current?.getBoundingClientRect();
      if (rect) {
        setBellPos({
          top: Math.round(rect.bottom + 10),
          right: Math.max(12, Math.round(window.innerWidth - rect.right)),
        });
      }
      refreshNotifications(selectedCategory);
    }
    setShowBellPopover(!showBellPopover);
  };

  const handleCategorySelect = (catId: string) => {
    setSelectedCategory(catId);
    refreshNotifications(catId);
  };

  return (
    <header className="h-12 bg-ink-950/85 backdrop-blur-xl border-b border-white/10 px-5 flex items-center justify-between sticky top-0 z-40 shadow-[0_6px_20px_rgba(0,0,0,0.35)]">
      {/* Universal Search — compact pill that expands on click */}
      <div className="relative mx-auto w-full max-w-md flex justify-center" ref={searchRef}>
        {!searchOpen ? (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Open search"
            className="btn-slant flex h-8 items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3 text-[11px] font-semibold text-slate-400 transition-all hover:border-[#69DDC9]/45 hover:bg-white/[0.08] hover:text-white hover:shadow-[0_0_16px_rgba(105,221,201,0.18)]"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Search…</span>
          </button>
        ) : (
          <div className="relative w-full animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-2">
              <div className="relative flex flex-1 items-center">
                <Search className="absolute left-3 w-3.5 h-3.5 text-slate-400" />
                <input
                  autoFocus
                  type="text"
                  value={searchQuery}
                  onChange={handleSearchChange}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearchSubmit();
                    if (e.key === 'Escape') {
                      handleClearSearch();
                      setSearchOpen(false);
                    }
                  }}
                  placeholder="Search subscriptions, payments, reports…"
                  className="btn-slant w-full border border-white/12 bg-ink-950/90 py-2 pl-9 pr-8 text-xs font-medium text-white placeholder-slate-400 shadow-inner transition focus:border-[#69DDC9]/60 focus:outline-none focus:ring-2 focus:ring-[#69DDC9]/25"
                />
                {searchQuery.length > 0 && (
                  <button
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    className="absolute right-2.5 rounded-full p-0.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                onClick={handleSearchSubmit}
                className="btn-slant h-8 shrink-0 border border-white/25 bg-gradient-to-b from-[#69DDC9] to-[#4FC1B7] px-4 text-xs font-bold text-white shadow-[0_0_37px_-9px_rgba(0,0,0,0.75)] transition hover:brightness-105 active:translate-y-px"
              >
                Search
              </button>
            </div>

            {/* Dropdown Suggestions */}
            {suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-2 overflow-hidden max-h-72 overflow-y-auto divide-y divide-white/8 rounded-2xl border border-white/12 bg-ink-950/97 shadow-[0_25px_60px_rgba(0,0,0,0.6)] animate-in fade-in duration-150">
                {suggestions.map((result) => (
                  <div
                    key={result.id}
                    onClick={() => handleSelectResult(result)}
                    className="flex cursor-pointer items-center justify-between px-4 py-2 transition hover:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-1.5 rounded-xl border ${
                        result.type === 'subscription'
                          ? 'bg-[#69DDC9]/10 border-[#69DDC9]/30 text-[#7FE7D9]'
                          : result.type === 'payment_method'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                          : 'bg-purple-500/10 border-purple-500/30 text-purple-400'
                      }`}>
                        {result.type === 'subscription' && <SubIcon className="w-3.5 h-3.5" />}
                        {result.type === 'payment_method' && <WalletIcon className="w-3.5 h-3.5" />}
                        {result.type === 'report' && <FileText className="w-3.5 h-3.5" />}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-white">{result.name}</p>
                        <p className="text-[10px] font-medium text-slate-400">{result.subtext}</p>
                      </div>
                    </div>
                    <span className="rounded-full border border-[#69DDC9]/35 bg-[#69DDC9]/15 px-2 py-0.5 text-[9px] font-semibold text-[#7FE7D9]">
                      {result.category}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {searchQuery.trim().length >= 1 && suggestions.length === 0 && hasSearched && (
              <div className="absolute left-0 right-0 top-full mt-2 rounded-2xl border border-rose-500/40 bg-ink-950/97 p-4 text-center shadow-[0_25px_60px_rgba(0,0,0,0.6)]">
                <SearchX className="w-6 h-6 text-rose-400 mx-auto mb-1 animate-bounce" />
                <p className="text-xs font-bold text-white">No matching result found</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bell Notification & Profile Controls */}
      <div className="flex items-center gap-3">
        <div className="relative" ref={bellRef}>
          <button
            onClick={handleBellToggle}
            className="relative p-1.5 rounded-xl bg-ink-900/90 border border-white/12 text-slate-300 hover:border-[#69DDC9]/50 hover:text-[#7FE7D9] hover:shadow-[0_0_16px_rgba(105,221,201,0.25)] hover:scale-105 active:translate-y-[1px] transition-all"
          >
            <Bell className="w-3.5 h-3.5" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-gradient-to-r from-rose-500 to-red-600 text-white text-[8px] font-bold w-3.5 h-3.5 rounded-full flex items-center justify-center animate-pulse border border-white/50">
                {unreadCount}
              </span>
            )}
          </button>

          {showBellPopover && bellPos &&
            createPortal(
              <div
                ref={bellPopRef}
                style={{ top: bellPos.top, right: bellPos.right }}
                className="fixed z-[100] w-[22rem] max-w-[calc(100vw-1.5rem)] bg-[#0A1017] border border-white/12 rounded-2xl shadow-[0_30px_70px_rgba(0,0,0,0.6)] p-4 animate-in fade-in slide-in-from-top-2 duration-200"
              >
              
              {/* Header */}
              <div className="flex justify-between items-center pb-2 border-b border-white/10 mb-3">
                <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <Sparkles className="w-3.5 h-3.5 text-[#7FE7D9]" /> Notifications
                </span>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button 
                      onClick={markAllAsRead} 
                      className="btn-slant flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-[#7FE7D9] transition hover:text-white"
                      title="Mark all as read"
                    >
                      <CheckCheck className="w-3 h-3" /> Mark Read
                    </button>
                  )}
                  <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-[#69DDC9]/15 text-[#7FE7D9] border border-[#69DDC9]/35">
                    {unreadCount} Unread
                  </span>
                </div>
              </div>

              {/* Notification Category Pills */}
              <div className="flex gap-1 overflow-x-auto pb-2 mb-2 no-scrollbar">
                {NOTIF_CATEGORIES.map((cat) => {
                  const CatIcon = cat.icon;
                  const isActive = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => handleCategorySelect(cat.id)}
                      className={`btn-slant px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 transition flex items-center gap-1 ${
                        isActive
                          ? 'bg-gradient-to-b from-[#0E9384] to-[#4FC1B7] text-white shadow-[0_4px_12px_rgba(14,147,132,0.35)]'
                          : 'bg-white/[0.06] text-slate-300 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <CatIcon className="w-3 h-3" />
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {/* Notification List */}
              <div className="max-h-64 overflow-y-auto flex flex-col gap-2 pr-1">
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-400 font-medium text-center py-6">No notifications in {selectedCategory}</p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => handleNotificationClick(n.id, n.subscription_id)}
                      className={`p-2.5 rounded-xl text-xs border cursor-pointer transition hover:brightness-125 ${
                        n.is_read 
                          ? 'bg-white/[0.03] border-white/8 text-slate-400' 
                          : 'bg-white/[0.07] border-[#69DDC9]/40 text-white shadow-md hover:border-[#69DDC9]/70'
                      }`}
                    >
                      <div className="flex justify-between items-start gap-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase bg-[#69DDC9]/15 text-[#7FE7D9] border border-[#69DDC9]/30">
                            {n.category || 'Renewal'}
                          </span>
                          <p className="font-bold text-white text-xs">{n.title}</p>
                        </div>
                        {!n.is_read && (
                          <button 
                            onClick={(e) => { e.stopPropagation(); markAsRead(n.id); }} 
                            className="text-slate-400 hover:text-emerald-400 transition"
                            title="Mark as Read"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 text-slate-200 text-[11px] font-medium leading-relaxed">{n.message}</p>
                    </div>
                  ))
                )}
              </div>

              </div>,
              document.body,
            )}
        </div>

        <div className="relative" ref={avatarRef}>
          <button
            type="button"
            onClick={() => setShowAvatarMenu((v) => !v)}
            aria-label="Account menu"
            aria-expanded={showAvatarMenu}
            data-avatar-trigger
            className="flex items-center rounded-full p-0.5 ring-1 ring-white/15 transition hover:ring-[#69DDC9]/60 hover:shadow-[0_0_16px_rgba(105,221,201,0.3)]"
          >
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt="Avatar"
                className="h-7 w-7 rounded-full object-cover shadow-md"
              />
            ) : (
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs font-bold text-[#0E9384] shadow-[0_4px_12px_rgba(105,221,201,0.45)]">
                {user?.full_name?.charAt(0) || 'U'}
              </div>
            )}
          </button>

          {showAvatarMenu && (
            <div
              data-avatar-popup
              className="absolute right-0 top-full mt-2 w-52 rounded-2xl border border-white/12 bg-[#0A1017] p-2 text-white shadow-[0_24px_70px_rgba(0,0,0,0.7)] animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="mb-1 rounded-xl border border-white/10 bg-white/[0.04] p-2">
                <p className="truncate text-[11px] font-semibold text-white">{user?.full_name || 'Account'}</p>
                <p className="truncate text-[9px] font-medium text-slate-400">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAvatarMenu(false);
                  navigate('/profile');
                }}
                className="slant-row mt-1"
                style={{ '--slant': '#0E9384', '--slant-body': 'linear-gradient(90deg, #0E9384 0%, #4FC1B7 100%)' } as React.CSSProperties}
              >
                <span className="slant-row__ico">
                  <User />
                </span>
                <span className="slant-row__body">View Profile</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAvatarMenu(false);
                  setShowSignoutConfirm(true);
                }}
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
      </div>

      <ConfirmModal
        isOpen={showSignoutConfirm}
        title="Sign Out of PAY-PULSE?"
        message="Are you sure you want to end this secure session and return to the sign in page? Any unsaved changes on the current page may be lost."
        confirmText="Yes, Sign Out"
        cancelText="Stay Logged In"
        onConfirm={() => {
          setShowSignoutConfirm(false);
          logout();
          navigate('/login', { replace: true });
        }}
        onCancel={() => setShowSignoutConfirm(false)}
      />
    </header>
  );
};
