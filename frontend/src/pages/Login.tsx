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

const fieldBase =
  'relative h-10 rounded-lg border border-[#E4E7EC] bg-white transition-all duration-150 focus-within:border-[#0C22DF] focus-within:shadow-[0_0_0_3px_rgba(12,34,223,.10)]';

const labelBase =
  'pointer-events-none absolute top-1/2 -translate-y-1/2 rounded bg-white px-1 text-[12px] font-medium text-[#98A2B3] transition-all duration-150 ease-out peer-focus:top-0 peer-focus:left-3 peer-focus:text-[10px] peer-focus:font-semibold peer-focus:text-[#667085] peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:left-3 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-semibold peer-[:not(:placeholder-shown)]:text-[#667085]';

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
  <div className={fieldBase}>
    <div className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[#98A2B3]">{icon}</div>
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
      className="peer h-full w-full rounded-lg border-0 bg-transparent px-9 pr-10 text-[13px] font-medium text-[#101828] outline-none ring-0 placeholder-transparent shadow-none [appearance:textfield] focus:outline-none focus:ring-0"
    />
    <label htmlFor={id} className={labelBase + ' left-9'}>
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
        <section className="pp-auth-card pp-fade-up mx-auto w-full max-w-[400px] rounded-[14px] p-6">
          <div className="mb-5 text-center">
            <Link to="/" className="pp-brand inline-block text-[20px] font-bold tracking-[.3em] text-[#101828] transition hover:text-[#0C22DF]">
              PAY-PULSE
            </Link>
            <p className="pp-tagline mt-2 text-[9px] font-medium uppercase tracking-[.12em] text-[#98A2B3]">
              Advanced Subscription Management Intelligence
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <FloatingInput
              id="login-identifier"
              label="User ID or Email"
              value={userId}
              onChange={setUserId}
              autoComplete="username"
              required
              icon={<Mail className="h-3.5 w-3.5" />}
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
              icon={<Fingerprint className="h-3.5 w-3.5" />}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 z-30 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-[#98A2B3] transition hover:text-[#0C22DF]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              }
            />

            <div className="flex items-center justify-between gap-3 text-[11px] text-[#667085]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#D0D5DD] accent-[#0C22DF]"
                />
                <span>Remember device</span>
              </label>
              <Link to="/forgot-password" className="font-semibold text-[#0C22DF] transition hover:text-[#0A1CB8]">
                Forgot password?
              </Link>
            </div>

            <button type="submit" disabled={isSubmitting} className="pp-premium-submit w-full">
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="mt-4">
            <Link to="/register" className="pp-secondary-action w-full text-center">
              Sign Up
            </Link>
            <div className="mt-2.5 text-center">
              <button
                type="button"
                onClick={() => setShowForgotUserIdModal(true)}
                className="text-[10px] font-semibold text-[#98A2B3] underline-offset-2 transition hover:text-[#0C22DF] hover:underline"
              >
                Forgot your User ID?
              </button>
            </div>
          </div>
        </section>
      </div>

      {showForgotUserIdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/40 p-4">
          <div className="pp-auth-card pp-fade-up relative w-full max-w-[360px] rounded-[14px] p-5">
            <button
              type="button"
              onClick={() => setShowForgotUserIdModal(false)}
              aria-label="Close"
              className="absolute right-3.5 top-3.5 grid h-7 w-7 place-items-center rounded-md text-[#98A2B3] transition hover:text-[#101828]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <h3 className="text-[15px] font-semibold text-[#101828]">Recover User ID</h3>
            <p className="mt-1 text-[11px] leading-relaxed text-[#667085]">
              Enter your registered e-mail. If an account exists, your User ID will be sent to you.
            </p>
            <form onSubmit={handleRecoverUserId} className="mt-3.5 space-y-2.5">
              <FloatingInput
                id="recover-email"
                label="Registered email"
                type="email"
                value={recoveryEmail}
                onChange={setRecoveryEmail}
                required
                icon={<Mail className="h-3.5 w-3.5" />}
              />
              <div className="grid grid-cols-2 gap-2">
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