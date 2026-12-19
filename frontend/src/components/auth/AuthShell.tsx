import React from 'react';
import { Link } from 'react-router-dom';
import { BellRing, LineChart, ShieldCheck } from 'lucide-react';
import { PulseMark } from './PulseMark';

/** Product tagline — must always render on exactly one line. */
const SIGNATURE = 'Advanced Subscription Management Intelligence';

type Width = 'login' | 'register' | 'narrow';

/** Body-gradient tone: `red` renders the red variant used by register/reset flows. */
type Tone = 'default' | 'red';

type AuthShellProps = {
  /** `split` = brand panel + form (login/register). `centered` = compact card (reset flows). */
  variant?: 'split' | 'centered';
  width?: Width;
  /** Extra class for the inner scroll container of tall forms. */
  scroll?: boolean;
  /** Gradient tone for the page background. */
  tone?: Tone;
  children: React.ReactNode;
};

const widthClass: Record<Width, string> = {
  login: 'ppa-col--login',
  register: 'ppa-col--register',
  narrow: 'ppa-col--narrow',
};

const Wordmark: React.FC = () => (
  <Link to="/" className="ppa-wordmark" aria-label="PAY-PULSE home">
    PAY-<span>PULSE</span>
  </Link>
);

const Signature: React.FC = () => <p className="ppa-signature">{SIGNATURE}</p>;

const features = [
  {
    icon: LineChart,
    title: 'Subscription intelligence',
    desc: 'Live spend, category and renewal analytics across every plan you hold.',
  },
  {
    icon: BellRing,
    title: 'Renewal alerts',
    desc: 'Timely reminders before each charge so no subscription slips past you.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure by design',
    desc: 'JWT sessions, role-based access and complete audit trails.',
  },
] as const;

const BrandPanel: React.FC = () => (
  <aside className="ppa-brand">
    <svg
      className="ppa-brand__watermark"
      viewBox="0 0 600 200"
      fill="none"
      stroke="currentColor"
      strokeWidth={14}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M0 110h90l40-70 70 130 55-105 45 75 55-45h245" />
    </svg>

    <div className="ppa-brand__top ppa-rise" style={{ animationDelay: '0.05s' }}>
      <div className="ppa-logo-row--left ppa-logo-row">
        <span className="ppa-mark ppa-mark--lg">
          <PulseMark size={24} />
        </span>
        <div>
          <Wordmark />
          <Signature />
        </div>
      </div>
    </div>

    <div className="ppa-brand__mid ppa-rise" style={{ animationDelay: '0.16s' }}>
      <h2 className="ppa-headline">
        Every subscription, <em>under command.</em>
      </h2>
      <p className="ppa-subcopy">
        PAY-PULSE consolidates your recurring spend, wallets and budgets into one
        secure command center — built for clarity, control and confident decisions.
      </p>

      <div className="ppa-features">
        {features.map(({ icon: Icon, title, desc }) => (
          <div className="ppa-feature" key={title}>
            <span className="ppa-feature__icon">
              <Icon size={16} strokeWidth={2} />
            </span>
            <div>
              <div className="ppa-feature__title">{title}</div>
              <div className="ppa-feature__desc">{desc}</div>
            </div>
          </div>
        ))}
      </div>
    </div>

    <div className="ppa-brand__foot ppa-rise" style={{ animationDelay: '0.28s' }}>
      <ShieldCheck size={14} strokeWidth={2} />
      <span>Protected by encrypted sessions, RBAC and immutable audit logging.</span>
    </div>
  </aside>
);

const MobileBrand: React.FC = () => (
  <header className="ppa-mobile-brand ppa-rise">
    <span className="ppa-mark">
      <PulseMark size={22} />
    </span>
    <Wordmark />
    <Signature />
  </header>
);

/** Compact brand header for centered layouts — stacked on mobile, inline on desktop. */
const CenterBrand: React.FC = () => (
  <>
    <div className="ppa-center-brand ppa-center-brand--stacked ppa-rise">
      <span className="ppa-mark">
        <PulseMark size={22} />
      </span>
      <Wordmark />
      <Signature />
    </div>
    <div className="ppa-center-brand ppa-center-brand--inline ppa-rise">
      <span className="ppa-mark">
        <PulseMark size={20} />
      </span>
      <div>
        <Wordmark />
        <Signature />
      </div>
    </div>
  </>
);

export const AuthShell: React.FC<AuthShellProps> = ({ variant = 'split', width = 'narrow', scroll, tone = 'default', children }) => {
  const pageClass = tone === 'red' ? 'ppa-page ppa-page--red' : 'ppa-page';
  if (variant === 'centered') {
    return (
      <div className={pageClass}>
        <div className="ppa-side">
          <div className={`ppa-side__inner${scroll ? ' ppa-side__inner--tall' : ''}`}>
            <div className={`ppa-col ${widthClass[width]} ppa-rise`}>
              <CenterBrand />
              {children}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={pageClass}>
      <div className="ppa-shell">
        <BrandPanel />
        <main className="ppa-side">
          <MobileBrand />
          <div className={`ppa-side__inner${scroll ? ' ppa-side__inner--tall' : ''}`}>
            <div className={`ppa-col ${widthClass[width]} ppa-rise`} style={{ animationDelay: '0.12s' }}>
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default AuthShell;
