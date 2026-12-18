import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Fingerprint, Loader2, Mail, X } from 'lucide-react';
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

const focusRing =
  'focus-within:border-[#0C22DF] focus-within:shadow-[0_0_0_3px_rgba(12,34,223,.14)]';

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
  <div className={`relative h-12 rounded-xl border border-[#D9DEE8] bg-white transition-all duration-200 ${focusRing}`}>
    <div className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[#0C22DF]">{icon}</div>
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
      className="peer h-full w-full rounded-xl border-0 bg-transparent px-11 pr-12 text-[14px] font-medium text-[#1F2430] outline-none ring-0 placeholder-transparent shadow-none [appearance:textfield] focus:bg-transparent focus:outline-none focus:ring-0"
    />
    <label
      htmlFor={id}
      className="pointer-events-none absolute left-10 top-1/2 z-20 -translate-y-1/2 rounded-md bg-white px-1.5 text-[14px] font-medium text-[#878AA1] transition-all duration-200 ease-out peer-focus:left-3 peer-focus:top-0 peer-focus:text-[11px] peer-focus:font-bold peer-focus:text-[#0C22DF] peer-[:not(:placeholder-shown)]:left-3 peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-[#0C22DF]"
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
        <section className="pp-auth-card pp-fade-up relative mx-auto w-full max-w-[420px] overflow-hidden rounded-[18px] p-7 shadow-xl">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-[#0C22DF] to-transparent" />

          <div className="mb-7 text-center">
            <Link
              to="/"
              className="pp-brand inline-block text-[30px] font-extrabold tracking-[.26em] text-[#454650] transition hover:text-[#0C22DF]"
            >
              PAY-PULSE
            </Link>
            <p className="pp-tagline mt-3 text-[10px] font-semibold uppercase tracking-[.18em] text-[#878AA1]">
              Advanced Subscription Management Intelligence
            </p>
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
                  className="absolute right-2 top-1/2 z-30 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg border border-[#D9DEE8] bg-white text-[#878AA1] transition hover:border-[#0C22DF]/40 hover:text-[#0C22DF]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />

            <div className="flex items-center justify-between gap-3 text-xs text-[#878AA1]">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-[#B5BCD2] accent-[#0C22DF]"
                />
                <span>Remember device</span>
              </label>
              <Link to="/forgot-password" className="font-bold text-[#0C22DF] transition hover:text-[#0A1CB8]">
                Forgot password?
              </Link>
            </div>

            <button type="submit" disabled={isSubmitting} className="pp-premium-submit pp-shuffle-hover w-full">
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="mt-5">
            <Link to="/register" className="pp-secondary-action pp-shuffle-hover w-full text-center">
              Sign Up
            </Link>
            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => setShowForgotUserIdModal(true)}
                className="text-[11px] font-bold text-[#878AA1] underline-offset-4 transition hover:text-[#0C22DF] hover:underline"
              >
                Forgot your User ID?
              </button>
            </div>
          </div>
        </section>
      </div>

      {showForgotUserIdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#454650]/45 p-4">
          <div className="pp-auth-card pp-fade-up relative w-full max-w-[380px] rounded-[18px] p-6 shadow-xl">
            <button
              type="button"
              onClick={() => setShowForgotUserIdModal(false)}
              aria-label="Close"
              className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg border border-[#D9DEE8] bg-white text-[#878AA1] transition hover:border-[#0C22DF]/40 hover:text-[#0C22DF]"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl border border-[#0C22DF]/25 bg-[#0C22DF]/[.07] text-[#0C22DF]">
              <Mail className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-extrabold text-[#454650]">Recover User ID</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#878AA1]">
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
                <button type="button" onClick={() => setShowForgotUserIdModal(false)} className="pp-secondary-action">
                  Cancel
                </button>
                <button type="submit" disabled={isRecovering} className="pp-premium-submit">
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