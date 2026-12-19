import React from 'react';

export const Footer: React.FC = () => (
  <footer className="py-2.5 text-center border-t border-white/8 bg-ink-950/70 mt-auto shrink-0">
    <p className="text-[10px] font-semibold text-slate-500">
      © {new Date().getFullYear()}{' '}
      <span className="font-bold text-slate-400">
        PAY-<span className="text-[#7FE7D9]">PULSE</span>
      </span>{' '}
      <span className="whitespace-nowrap">· Advanced Subscription Management Intelligence</span>
    </p>
  </footer>
);
