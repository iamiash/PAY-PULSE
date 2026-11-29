import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Fingerprint, Loader2, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

type FloatingInputProps = {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  required?: boolean;
  accent: 'amber' | 'cyan' | 'emerald' | 'violet' | 'rose';
  icon: React.ReactNode;
  rightSlot?: React.ReactNode;
  onFocus?: () => void;
  onBlur?: () => void;
};

const accentMap = {
  amber: 'focus-within:border-[#FECB6E] focus-within:shadow-[0_0_0_1px_rgba(254,203,110,.55),0_0_28px_rgba(254,203,110,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  cyan: 'focus-within:border-[#38BDF8] focus-within:shadow-[0_0_0_1px_rgba(56,189,248,.55),0_0_28px_rgba(56,189,248,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  emerald: 'focus-within:border-[#10B981] focus-within:shadow-[0_0_0_1px_rgba(16,185,129,.55),0_0_28px_rgba(16,185,129,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  violet: 'focus-within:border-[#A78BFA] focus-within:shadow-[0_0_0_1px_rgba(167,139,250,.55),0_0_28px_rgba(167,139,250,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  rose: 'focus-within:border-[#FB7185] focus-within:shadow-[0_0_0_1px_rgba(251,113,133,.55),0_0_28px_rgba(251,113,133,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
};

const FloatingInput: React.FC<FloatingInputProps> = ({
  id,
  label,
  type = 'text',
  value,
  onChange,
  autoComplete,
  required,
  accent,
  icon,
  rightSlot,
  onFocus,
  onBlur,
}) => {
  return (
    <div className={`relative h-11 rounded-2xl border border-white/12 bg-[#070B14]/90 ${accentMap[accent]} transition-all duration-300`}>
      <div className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[#FECB6E]">
        {icon}
      </div>
      <input
        id={id}
        type={type}
        value={value}
        required={required}
        autoComplete={autoComplete}
        placeholder=" "
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(e) => onChange(e.target.value)}
        className="peer h-full w-full rounded-2xl border-0 bg-transparent px-11 pr-12 text-[13px] font-bold text-white outline-none ring-0 placeholder-transparent shadow-none [appearance:textfield] focus:bg-transparent focus:outline-none focus:ring-0"
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-10 top-1/2 z-20 -translate-y-1/2 rounded-lg px-1.5 text-[13px] font-bold text-slate-400 transition-all duration-300 ease-out peer-focus:left-3 peer-focus:top-0 peer-focus:bg-[#141A27] peer-focus:text-[11px] peer-focus:text-[#FECB6E] peer-focus:shadow-[0_0_12px_rgba(254,203,110,.12)] peer-[:not(:placeholder-shown)]:left-3 peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:bg-[#141A27] peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:text-[#FECB6E]"
      >
        {label}
      </label>
      {rightSlot}
    </div>
  );
};

export const Login: React.FC = () => {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showForgotUserIdModal, setShowForgotUserIdModal] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [isRecovering, setIsRecovering] = useState(false);

  const { login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const isAdminIdentifier = useMemo(() => {
    const v = userId.trim().toLowerCase();
    return v.startsWith('adm-') || v.includes('admin');
  }, [userId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const identifier = userId.trim();
    if (!identifier || !password) {
      showToast('Please enter your User ID/email and password.', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      const payload = { identifier, user_id: identifier, email: identifier, password, remember_me: rememberDevice };
      let res;
      try {
        res = isAdminIdentifier ? await authApi.adminLogin(payload) : await authApi.login(payload);
      } catch (firstError) {
        if (!isAdminIdentifier) throw firstError;
        res = await authApi.login(payload);
      }

      login(res.data.access_token, res.data.user, res.data.refresh_token, res.data.session_id);
      showToast('Signed in successfully!', 'success');
      const role = String(res.data.user.role || '').toUpperCase();
      navigate(role === 'ADMIN' || role === 'SUPER_ADMIN' ? '/admin/dashboard' : '/dashboard', { replace: true });
    } catch (err: any) {
      showToast(getApiErrorMessage(err, 'Invalid credentials or account is not active.'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecoverUserId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRecovering) return;
    try {
      setIsRecovering(true);
      await authApi.resendUserId(recoveryEmail.trim().toLowerCase());
      showToast('If an account exists, your User ID has been emailed to you.', 'info');
      setShowForgotUserIdModal(false);
      setRecoveryEmail('');
    } catch {
      showToast('If an account exists, your User ID has been emailed to you.', 'info');
    } finally {
      setIsRecovering(false);
    }
  };

  return (
    <div className={`relative min-h-screen overflow-hidden auth-bg-wrapper pp-auth-nextgen ${isFocused ? 'is-focused' : ''}`}>
      <div className="pointer-events-none absolute inset-0 pp-auth-orb-grid" />
      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-6">
        <section className="pp-auth-card mx-auto w-full max-w-[410px] rounded-[1.75rem] p-6 shadow-2xl">
          <div className="mb-5 text-center">
            <Link to="/" className="mx-auto mb-4 inline-flex items-center gap-2 rounded-2xl border border-[#FECB6E]/25 bg-white/[.035] px-3 py-2 text-xs font-black text-[#FECB6E] hover:text-white">
              PAYPULSE
            </Link>
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl border border-[#FECB6E]/35 bg-[#FECB6E]/10 text-[#FECB6E]">
              <LockKeyhole className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#FFD89B] via-[#FECB6E] to-[#38BDF8]">Welcome back</h1>
            <p className="mt-1 text-[11px] font-semibold text-slate-400">Secure access to your PayPulse workspace</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <FloatingInput
              id="login-identifier"
              label="User ID or Email"
              value={userId}
              onChange={setUserId}
              autoComplete="username"
              required
              accent="amber"
              icon={<Mail className="h-4 w-4" />}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
            />

            <FloatingInput
              id="login-password"
              label="Password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
              required
              accent="cyan"
              icon={<Fingerprint className="h-4 w-4 text-cyan-300" />}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2 top-1/2 z-30 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-xl border border-white/10 bg-white/[.045] text-slate-300 hover:text-white hover:shadow-none"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />

            <div className="flex items-center justify-between gap-3 text-[11px] text-slate-400">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={rememberDevice} onChange={(e) => setRememberDevice(e.target.checked)} className="h-4 w-4 rounded border-[#CBA378] accent-[#FECB6E]" />
                <span>Remember device</span>
              </label>
              <Link to="/forgot-password" className="font-bold text-[#FECB6E] hover:text-cyan-200">Forgot password?</Link>
            </div>

            <button type="submit" disabled={isSubmitting} className="pp-premium-submit pp-shuffle-hover w-full !min-h-[2.65rem] !rounded-2xl !text-[12px]">
              {isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Signing in...</> : <><ShieldCheck className="h-4 w-4" /> Sign In</>}
            </button>
          </form>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setShowForgotUserIdModal(true)} className="pp-secondary-action pp-shuffle-hover !min-h-[2.4rem] !rounded-2xl text-center">Forgot User ID?</button>
            <Link to="/register" className="pp-secondary-action pp-shuffle-hover !min-h-[2.4rem] !rounded-2xl text-center">Create Account</Link>
          </div>
        </section>
      </div>

      {showForgotUserIdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xl">
          <div className="pp-auth-card relative w-full max-w-[360px] p-5">
            <button type="button" onClick={() => setShowForgotUserIdModal(false)} className="absolute right-4 top-4 text-slate-400 hover:text-white">×</button>
            <h3 className="text-center text-lg font-black text-[#FECB6E]">Recover User ID</h3>
            <p className="mt-1 text-center text-xs text-slate-400">Enter your registered email. If an account exists, your User ID will be sent by backend email/outbox.</p>
            <form onSubmit={handleRecoverUserId} className="mt-4 space-y-3">
              <FloatingInput id="recover-email" label="Registered email" type="email" value={recoveryEmail} onChange={setRecoveryEmail} required accent="amber" icon={<Mail className="h-4 w-4" />} />
              <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setShowForgotUserIdModal(false)} className="pp-secondary-action">Cancel</button><button type="submit" disabled={isRecovering} className="pp-premium-submit text-xs">{isRecovering ? 'Sending...' : 'Send ID'}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;