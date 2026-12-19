import React from 'react';
import { Link } from 'react-router-dom';
import { PulseMark } from './PulseMark';

/** Product tagline — must always render on exactly one line. */
const SIGNATURE = 'Advanced Subscription Management Intelligence';

type Width = 'login' | 'register' | 'narrow';

/** Body-gradient tone: `red` renders the red variant used by register/reset flows. */
type Tone = 'default' | 'red';

type AuthShellProps = {
  width?: Width;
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

/** Brand header — mark, wordmark and signature centered at the top of every auth page. */
const CenterBrand: React.FC = () => (
  <header className="ppa-center-brand ppa-rise">
    <span className="ppa-mark ppa-mark--lg">
      <PulseMark size={24} />
    </span>
    <Wordmark />
    <Signature />
  </header>
);

export const AuthShell: React.FC<AuthShellProps> = ({ width = 'narrow', tone = 'default', children }) => {
  const pageClass = tone === 'red' ? 'ppa-page ppa-page--red' : 'ppa-page';
  return (
    <div className={pageClass}>
      <div className="ppa-auth">
        <CenterBrand />
        <main className="ppa-auth__body">
          <div className={`ppa-col ${widthClass[width]} ppa-rise`} style={{ animationDelay: '0.12s' }}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};

export default AuthShell;
