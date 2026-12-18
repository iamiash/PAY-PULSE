import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Fingerprint, Loader2, LockKeyhole, Mail, ShieldCheck, X } from 'lucide-react';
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
  icon: React.ReactNode;
  rightSlot?: React.ReactNode;
  onFocus?: () => void;
  onBlur?: () => void;
};

const focusGlow =
  'focus-within:border-[#FECB6E] focus-within:shadow-[0_0_0_1px_rgba(254,203,110,.5),0_0_24px_rgba(254,203,110,.14),inset_0_2px_8px_rgba(0,0,0,.5)]';

const FloatingInput: React.FC<FloatingInputProps> = ({
  id,
  label,
  type = 'text',
  value,
  onChange,
  autoComplete,
  required,
  icon,
  rightSlot,
  onFocus,
  onBlur,
}) => (
  <div className={`relative h-11 rounded-xl border border-white/10 bg-[#070B14]/95 transition-all duration-300 ${focusGlow}`}>
    <div className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[#FECB6E]">{icon}</div>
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
      className="peer h-full w-full rounded-xl border-0 bg-transparent px-11 pr-12 text-[13px] font-semibold text-white outline-none ring-0 placeholder-transparent shadow-none [appearance:textfield] focus:bg-transparent focus:outline-none focus:ring-0"
    />
    <label
      htmlFor={id}
      className="pointer-events-none absolute left-10 top-1/2 z-20 -translate-y-1/2 rounded-md px-1.5 text-[13px] font-semibold text-slate-400 transition-all duration-300 ease-out peer-focus:left-3 peer-focus:top-0 peer-focus:bg-[#141A27] peer-focus:text-[11px] peer-focus:font-bold peer-focus:text-[#FECB6E] peer-[:not(:placeholder-shown)]:left-3 peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:bg-[#141A27] peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-[#FECB6E]"
    >
      {label}
    </label>
    {rightSlot}
  </div>
);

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
    } catch (err) {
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
        <section className="pp-auth-card pp-fade-up relative mx-auto w-full max-w-[420px] overflow-hidden rounded-[1.75rem] p-7 shadow-2xl">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-[#FECB6E] to-transparent" />

          <div className="mb-6 text-center">
            <Link
              to="/"
              className="mx-auto mb-4 inline-flex items-center gap-2 rounded-xl border border-[#FECB6E]/30 bg-[#FECB6E]/[.07] px-4 py-2 text-[13px] font-extrabold tracking-[.22em] text-[#FECB6E] transition hover:bg-[#FECB6E]/15 hover:text-white"
            >
              PAY-PULSE
            </Link>
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-[#FECB6E]/35 bg-[#FECB6E]/10 text-[#FECB6E] shadow-[0_0_28px_rgba(254,203,110,.18)]">
              <LockKeyhole className="h-6 w-6" />
            </div>
            <h1 className="bg-gradient-to-r from-[#FFE7B8] via-[#FECB6E] to-[#CBA378] bg-clip-text text-[26px] font-extrabold leading-tight tracking-tight text-transparent">
              Welcome back
            </h1>
            <p className="mt-1.5 text-xs font-medium text-[#B8B8AC]">Secure access to your PAY-PULSE workspace</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <FloatingInput
              id="login-identifier"
              label="User ID or Email"
              value={userId}
              onChange={setUserId}
              autoComplete="username"
              required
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
              icon={<Fingerprint className="h-4 w-4" />}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2 top-1/2 z-30 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg border border-white/10 bg-white/[.05] text-slate-300 transition hover:border-[#FECB6E]/40 hover:text-[#FECB6E]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />

            <div className="flex items-center justify-between gap-3 text-xs text-[#B8B8AC]">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBA378] accent-[#FECB6E]"
                />
                <span>Remember device</span>
              </label>
              <Link to="/forgot-password" className="font-bold text-[#FECB6E] transition hover:text-white">
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="pp-premium-submit pp-shuffle-hover w-full !min-h-[2.9rem] !rounded-xl !text-[13px]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Signing in...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" /> Sign In
                </>
              )}
            </button>
          </form>

          <div className="mt-5">
            <Link
              to="/register"
              className="pp-secondary-action pp-shuffle-hover w-full !min-h-[2.7rem] !rounded-xl text-center !text-[13px]"
            >
              Create Account
            </Link>
            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => setShowForgotUserIdModal(true)}
                className="text-[11px] font-bold text-[#B8B8AC] underline-offset-4 transition hover:text-[#FECB6E] hover:underline"
              >
                Forgot your User ID?
              </button>
            </div>
          </div>
        </section>
      </div>

      {showForgotUserIdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="pp-auth-card pp-fade-up relative w-full max-w-[380px] rounded-2xl p-6">
            <button
              type="button"
              onClick={() => setShowForgotUserIdModal(false)}
              aria-label="Close"
              className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[.05] text-slate-400 transition hover:border-[#FECB6E]/40 hover:text-[#FECB6E]"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl border border-[#FECB6E]/35 bg-[#FECB6E]/10 text-[#FECB6E]">
              <Mail className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-extrabold text-[#FECB6E]">Recover User ID</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#B8B8AC]">
              Enter your registered e-mail. If an account exists, your User ID will be sent to you.
            </p>
            <form onSubmit={handleRecoverUserId} className="mt-4 space-y-3">
              <FloatingInput
                id="recover-email"
                label="Registered email"
                type="email"
                value={recoveryEmail}
                onChange={setRecoveryEmail}
                required
                icon={<Mail className="h-4 w-4" />}
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowForgotUserIdModal(false)}
                  className="pp-secondary-action !min-h-[2.6rem] !rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecovering}
                  className="pp-premium-submit !min-h-[2.6rem] !rounded-xl !text-[12px]"
                >
                  {isRecovering ? 'Sending...' : 'Send ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;