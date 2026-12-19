import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BellRing,
  CheckCircle2,
  CreditCard,
  Lock,
  PiggyBank,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { PulseMark } from '../components/auth/PulseMark';

const SIGNATURE = 'Advanced Subscription Management Intelligence';

const features = [
  {
    icon: CreditCard,
    title: 'Subscription Tracking',
    desc: 'Consolidate all recurring SaaS, streaming, and utility bills into one organized multi-category table.',
    tone: 'text-[#7FE7D9] bg-[#69DDC9]/10 border-[#69DDC9]/30', glow: 'glow-teal',
  },
  {
    icon: BellRing,
    title: 'Renewal Management',
    desc: 'Get timely notification alerts before billing dates to avoid unexpected auto-renewal charges.',
    tone: 'text-[#C4B5FD] bg-[#A78BFA]/10 border-[#A78BFA]/30', glow: 'glow-violet',
  },
  {
    icon: BarChart3,
    title: 'Spending Analytics',
    desc: 'Gain clarity with monthly projections, category distributions, and multi-currency cost trends.',
    tone: 'text-[#93C5FD] bg-[#60A5FA]/10 border-[#60A5FA]/30', glow: 'glow-blue',
  },
  {
    icon: PiggyBank,
    title: 'Smart Savings',
    desc: 'Uncover duplicate services, idle subscriptions, and annual billing discount recommendations.',
    tone: 'text-[#6EE7B7] bg-[#10B981]/10 border-[#10B981]/30', glow: 'glow-emerald',
  },
] as const;

const steps = [
  { icon: PlusCircle, title: 'Add Subscriptions', desc: 'Enter subscription plans, costs, and cycle details.', tone: 'text-[#7FE7D9]' },
  { icon: Wallet, title: 'Connect Payment Sources', desc: 'Link cards, bank accounts, or mobile banking.', tone: 'text-[#A7EFE3]' },
  { icon: TrendingUp, title: 'Track Spending', desc: 'Monitor continuous outgoings and upcoming renewals.', tone: 'text-[#A7EFE3]' },
  { icon: PiggyBank, title: 'Discover Savings', desc: 'Apply smart insights to trim unnecessary costs.', tone: 'text-[#6EE7B7]' },
] as const;

const modalContent = {
  about: {
    title: 'About PAY-PULSE',
    icon: <Sparkles className="w-4 h-4 text-[#7FE7D9]" />,
    body: 'PAY-PULSE empowers individuals and organizations to regain control over recurring digital subscriptions. By consolidating billing cycles, tracking encrypted payment sources, and generating smart savings recommendations, PAY-PULSE turns subscription clutter into structured financial clarity.',
  },
  privacy: {
    title: 'Privacy Policy',
    icon: <Lock className="w-4 h-4 text-[#6EE7B7]" />,
    body: 'Your privacy is paramount. PAY-PULSE encrypts sensitive payment account references using Fernet symmetric encryption and bcrypt password hashing. We do not sell or expose user financial data to third parties.',
  },
  terms: {
    title: 'Terms of Service',
    icon: <CheckCircle2 className="w-4 h-4 text-[#A7EFE3]" />,
    body: 'By using PAY-PULSE, you agree to maintain accurate account details. All tracking tools and analytics outputs are provided for informational subscription management purposes.',
  },
  contact: {
    title: 'Contact Support',
    icon: null,
    body: 'Have questions or suggestions? Reach out to our team at:',
  },
} as const;

type ModalKey = keyof typeof modalContent;

export const Landing: React.FC = () => {
  const navigate = useNavigate();
  const [activeModal, setActiveModal] = useState<ModalKey | null>(null);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const modal = activeModal ? modalContent[activeModal] : null;

  return (
    <div className="ppa-page flex flex-col selection:bg-[#69DDC9] selection:text-[#060A14]">
      {/* ------------------------------------------------------------ header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-ink-950/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link to="/" className="group flex items-center gap-2.5">
            <span className="ppa-mark h-9 w-9">
              <PulseMark size={18} />
            </span>
            <span className="text-[17px] font-extrabold tracking-tight text-white">
              PAY-<span className="bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] bg-clip-text text-transparent">PULSE</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-[12px] font-semibold text-slate-300 md:flex">
            <button onClick={() => scrollToSection('features')} className="transition-colors hover:text-[#7FE7D9]">
              Features
            </button>
            <button onClick={() => scrollToSection('how-it-works')} className="transition-colors hover:text-[#7FE7D9]">
              How It Works
            </button>
            <button onClick={() => setActiveModal('about')} className="transition-colors hover:text-[#7FE7D9]">
              About
            </button>
            <button onClick={() => setActiveModal('contact')} className="transition-colors hover:text-[#7FE7D9]">
              Contact
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              to="/login"
              className="rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-[12px] font-semibold text-slate-200 transition-all hover:border-[#69DDC9]/50 hover:text-white"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="ppa-btn ppa-btn--primary ppa-btn--sm"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      {/* -------------------------------------------------------------- hero */}
      <section className="relative mx-auto flex w-full max-w-5xl flex-col items-center px-4 pb-20 pt-16 text-center sm:pt-20">
        <div className="pointer-events-none absolute left-1/2 top-1/3 h-72 w-72 -translate-x-1/2 rounded-full bg-[#0E9384]/12 blur-3xl" />

        <div className="relative flex flex-col items-center gap-2.5">
          <span className="ppa-mark ppa-mark--lg">
            <PulseMark size={24} />
          </span>
          <span className="text-lg font-extrabold tracking-[0.05em] text-white">
            PAY-<span className="bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] bg-clip-text text-transparent">PULSE</span>
          </span>
          <p className="ppa-signature">{SIGNATURE}</p>
        </div>

        <div className="relative mt-7 inline-flex items-center gap-2 rounded-full border border-[#69DDC9]/30 bg-[#69DDC9]/8 px-3.5 py-1 text-[11px] font-semibold text-[#7FE7D9]">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Next-Generation Subscription Management Platform</span>
        </div>

        <h1 className="relative mt-5 max-w-3xl bg-gradient-to-r from-white via-[#D5F5EF] to-[#7FE7D9] bg-clip-text text-3xl font-extrabold leading-[1.15] tracking-tight text-transparent sm:text-4xl md:text-[2.75rem]">
          Take control of every subscription you pay for.
        </h1>

        <p className="relative mt-4 max-w-2xl text-[13px] leading-relaxed text-slate-300 sm:text-sm">
          Track subscriptions, monitor renewal dates, manage payment sources, analyze spending, and discover
          potential savings — all in one high-precision workspace.
        </p>

        <div className="relative mt-8 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row">
          <button
            onClick={() => navigate('/login')}
            className="ppa-btn ppa-btn--primary w-full sm:w-auto"
          >
            Get Started Free
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </button>
          <button
            onClick={() => scrollToSection('features')}
            className="ppa-btn ppa-btn--ghost w-full sm:w-auto"
          >
            Explore Features
          </button>
        </div>
      </section>

      {/* ---------------------------------------------------------- features */}
      <section id="features" className="mx-auto w-full max-w-6xl px-4 py-14">
        <div className="mb-10 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7FE7D9]">Capabilities</p>
          <h2 className="mt-1.5 text-xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(2,6,16,0.5)] sm:text-2xl">
            Everything You Need To Master Subscriptions
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {features.map(({ icon: Icon, title, desc, tone, glow }) => (
            <div
              key={title}
              className={`ppa-panel group p-5 transition-transform duration-200 hover:-translate-y-1 ${glow}`}
            >
              <span className={`grid h-10 w-10 place-items-center rounded-xl border ${tone}`}>
                <Icon className="h-5 w-5" strokeWidth={2} />
              </span>
              <h3 className="mt-3.5 text-[13.5px] font-bold text-white">{title}</h3>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-300">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------ how it works */}
      <section id="how-it-works" className="mx-auto w-full max-w-5xl px-4 py-14">
        <div className="mb-10 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7FE7D9]">Simple Workflow</p>
          <h2 className="mt-1.5 text-xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(2,6,16,0.5)] sm:text-2xl">
            How PAY-PULSE Works
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
          {steps.map(({ icon: Icon, title, desc, tone }, index) => (
            <div key={title} className="ppa-panel p-4 text-center">
              <span className="mx-auto grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-[#0E9384] to-[#4FC1B7] text-[11px] font-bold text-white shadow-[0_4px_14px_rgba(14,147,132,0.4)]">
                {index + 1}
              </span>
              <Icon className={`mx-auto mt-3 h-5 w-5 ${tone}`} strokeWidth={2} />
              <h4 className="mt-2 text-[12.5px] font-bold text-white">{title}</h4>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------ footer */}
      <footer className="mt-auto border-t border-white/10 bg-ink-950/70 px-4 py-10 text-[11px]">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 md:grid-cols-4">
          <div className="md:col-span-1">
            <div className="flex items-center gap-2">
              <span className="ppa-mark h-7 w-7 rounded-lg">
                <PulseMark size={14} />
              </span>
              <span className="text-[13px] font-extrabold text-white">
                PAY-<span className="bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] bg-clip-text text-transparent">PULSE</span>
              </span>
            </div>
            <p className="ppa-signature ppa-signature--compact ppa-mt-xs">{SIGNATURE}</p>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              Smart subscription tracking and financial outgoing management platform.
            </p>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#7FE7D9]">Navigation</p>
            <ul className="space-y-1.5 text-slate-300">
              <li><button onClick={() => scrollToSection('features')} className="transition hover:text-white">Features</button></li>
              <li><button onClick={() => scrollToSection('how-it-works')} className="transition hover:text-white">How It Works</button></li>
              <li><button onClick={() => setActiveModal('about')} className="transition hover:text-white">About Us</button></li>
            </ul>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#7FE7D9]">Legal &amp; Compliance</p>
            <ul className="space-y-1.5 text-slate-300">
              <li><button onClick={() => setActiveModal('privacy')} className="transition hover:text-white">Privacy Policy</button></li>
              <li><button onClick={() => setActiveModal('terms')} className="transition hover:text-white">Terms of Service</button></li>
            </ul>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#7FE7D9]">Support</p>
            <ul className="space-y-1.5 text-slate-300">
              <li><button onClick={() => setActiveModal('contact')} className="transition hover:text-white">Contact Us</button></li>
              <li><Link to="/login" className="transition hover:text-white">Account Login</Link></li>
              <li><Link to="/register" className="transition hover:text-white">Create Account</Link></li>
            </ul>
          </div>
        </div>

        <div className="mx-auto mt-8 flex max-w-6xl flex-col items-center justify-between gap-2 border-t border-white/8 pt-6 text-center text-[10.5px] text-slate-400 sm:flex-row sm:text-left">
          <p>© {new Date().getFullYear()} PAY-PULSE. All rights reserved.</p>
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#6EE7B7]" />
            <span>Encrypted data storage</span>
          </div>
        </div>
      </footer>

      {/* ------------------------------------------------------- info modals */}
      {activeModal && modal && (
        <div className="ppa-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="landing-modal-title">
          <div className="ppa-panel ppa-modal">
            <button
              onClick={() => setActiveModal(null)}
              className="ppa-icon-btn ppa-modal__close"
              aria-label="Close dialog"
            >
              ✕
            </button>
            <div className="ppa-panel__body">
              <h3 id="landing-modal-title" className="ppa-title ppa-title--sm flex items-center gap-2">
                {modal.icon}
                {modal.title}
              </h3>
              <p className="ppa-hint ppa-mt-sm">{modal.body}</p>

              {activeModal === 'contact' && (
                <div className="ppa-userid-box ppa-mt-sm ppa-text-left">
                  <div className="ppa-userid-box__value ppa-userid-box__value--sm">support@paypulse-app.com</div>
                </div>
              )}

              <button
                onClick={() => setActiveModal(null)}
                className="ppa-btn ppa-btn--ghost ppa-btn--block ppa-mt-sm"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Landing;
