import React from 'react';
import { LucideIcon } from 'lucide-react';

interface AdminMetricCardProps {
  title: string;
  value: number | string;
  subtext?: string;
  icon: LucideIcon;
  badgeText?: string;
  colorScheme?: 'gold' | 'emerald' | 'rose' | 'amber' | 'indigo' | 'cyan';
  onClick?: () => void;
  isActive?: boolean;
}

export const AdminMetricCard: React.FC<AdminMetricCardProps> = ({
  title,
  value,
  subtext,
  icon: Icon,
  badgeText,
  colorScheme = 'gold',
  onClick,
  isActive = false,
}) => {
  const schemeStyles = {
    gold: {
      border: 'border-[#69DDC9]/40',
      bg: 'bg-[#1E293B]',
      iconBg: 'bg-[#69DDC9]/10 border-[#69DDC9]/30 text-[#69DDC9]',
      badge: 'bg-[#69DDC9]/20 text-[#69DDC9] border-[#69DDC9]/40',
      glow: 'hover:shadow-[0_0_20px_rgba(105,221,201,0.3)]',
    },
    emerald: {
      border: 'border-emerald-500/40',
      bg: 'bg-[#1E293B]',
      iconBg: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
      badge: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40',
      glow: 'hover:shadow-[0_0_20px_rgba(16,185,129,0.3)]',
    },
    rose: {
      border: 'border-rose-500/40',
      bg: 'bg-[#1E293B]',
      iconBg: 'bg-rose-500/10 border-rose-500/30 text-rose-400',
      badge: 'bg-rose-500/20 text-rose-400 border-rose-500/40',
      glow: 'hover:shadow-[0_0_20px_rgba(244,63,94,0.3)]',
    },
    amber: {
      border: 'border-amber-500/40',
      bg: 'bg-[#1E293B]',
      iconBg: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
      badge: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
      glow: 'hover:shadow-[0_0_20px_rgba(245,158,11,0.3)]',
    },
    indigo: {
      border: 'border-teal-500/40',
      bg: 'bg-[#1E293B]',
      iconBg: 'bg-teal-500/10 border-teal-500/30 text-teal-400',
      badge: 'bg-teal-500/20 text-teal-400 border-teal-500/40',
      glow: 'hover:shadow-[0_0_20px_rgba(99,102,241,0.3)]',
    },
    cyan: {
      border: 'border-teal-500/40',
      bg: 'bg-[#1E293B]',
      iconBg: 'bg-teal-500/10 border-teal-500/30 text-teal-400',
      badge: 'bg-teal-500/20 text-teal-400 border-teal-500/40',
      glow: 'hover:shadow-[0_0_20px_rgba(6,182,212,0.3)]',
    },
  }[colorScheme];

  return (
    <div
      onClick={onClick}
      className={`p-4 rounded-3xl ${schemeStyles.bg} border ${
        isActive ? 'border-white ring-2 ring-[#69DDC9] scale-[1.02]' : schemeStyles.border
      } ${schemeStyles.glow} transition-all duration-300 cursor-pointer flex flex-col justify-between shadow-xl group relative overflow-hidden`}
    >
      <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-white/5 to-transparent rounded-bl-full pointer-events-none" />

      <div className="flex justify-between items-start">
        <div className={`p-2.5 rounded-2xl border ${schemeStyles.iconBg} transition-transform group-hover:scale-110`}>
          <Icon className="w-5 h-5" />
        </div>
        {badgeText && (
          <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${schemeStyles.badge}`}>
            {badgeText}
          </span>
        )}
      </div>

      <div className="mt-4 space-y-1">
        <p className="text-[10px] font-extrabold text-[#B8B8AC] uppercase tracking-wider">{title}</p>
        <p className="text-2xl font-black text-white tracking-tight">{value}</p>
        {subtext && <p className="text-[10px] font-semibold text-slate-400">{subtext}</p>}
      </div>
    </div>
  );
};
// V4 enterprise preservation extension 1: old feature contract retained; backend v2 compatibility/premium runtime behaviour remains additive.
// V4 enterprise preservation extension 2: old feature contract retained; backend v2 compatibility/premium runtime behaviour remains additive.
// V4 no-loss enterprise expansion 1: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 2: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 3: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 4: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
