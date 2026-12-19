import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Fingerprint, Loader2, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { AuthShell } from '../components/auth/AuthShell';
import { AuthField } from '../components/auth/AuthField';

export const Login: React.FC = () => {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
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
    <AuthShell variant="split" width="login">
      <section className="ppa-panel" aria-labelledby="login-title">
        <div className="ppa-panel__body">
          <header className="ppa-panel__header">
            <h1 id="login-title" className="ppa-title">
              Welcome back
            </h1>
            <p className="ppa-subtitle">Sign in to continue to your PAY-PULSE workspace.</p>
          </header>

          <form onSubmit={handleSubmit} className="ppa-form">
            <AuthField
              id="login-identifier"
              label="User ID or Email"
              value={userId}
              onChange={setUserId}
              autoComplete="username"
              required
              icon={<Mail size={15} strokeWidth={2} />}
            />

            <AuthField
              id="login-password"
              label="Password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
              required
              icon={<Fingerprint size={15} strokeWidth={2} />}
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="ppa-icon-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} strokeWidth={2} /> : <Eye size={15} strokeWidth={2} />}
                </button>
              }
            />

            <div className="ppa-row">
              <label className="ppa-check">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                />
                <span>Remember device</span>
              </label>
              <Link to="/forgot-password" className="ppa-link">
                Forgot password?
              </Link>
            </div>

            <button type="submit" disabled={isSubmitting} className="ppa-btn ppa-btn--primary ppa-btn--block">
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Signing in…
                </>
              ) : (
                <>
                  <LogIn size={15} strokeWidth={2.2} /> Sign In
                </>
              )}
            </button>

            <div className="ppa-divider">New to PAY-PULSE?</div>

            <div className="ppa-grid ppa-grid--2">
              <button type="button" onClick={() => setShowForgotUserIdModal(true)} className="ppa-btn ppa-btn--ghost">
                Recover User ID
              </button>
              <Link to="/register" className="ppa-btn ppa-btn--ghost">
                Create Account
              </Link>
            </div>
          </form>
        </div>
      </section>

      {showForgotUserIdModal && (
        <div className="ppa-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="recover-title">
          <div className="ppa-panel ppa-modal">
            <button
              type="button"
              onClick={() => setShowForgotUserIdModal(false)}
              className="ppa-icon-btn ppa-modal__close"
              aria-label="Close dialog"
            >
              ✕
            </button>
            <div className="ppa-panel__body">
              <h3 id="recover-title" className="ppa-title ppa-title--sm">
                Recover User ID
              </h3>
              <p className="ppa-hint ppa-mt-xs">
                Enter your registered email. If an account exists, your User ID will be sent to you.
              </p>

              <form onSubmit={handleRecoverUserId} className="ppa-form ppa-form--follow">
                <AuthField
                  id="recover-email"
                  label="Registered email"
                  type="email"
                  value={recoveryEmail}
                  onChange={setRecoveryEmail}
                  required
                  icon={<Mail size={15} strokeWidth={2} />}
                />
                <div className="ppa-grid ppa-grid--2">
                  <button type="button" onClick={() => setShowForgotUserIdModal(false)} className="ppa-btn ppa-btn--ghost">
                    Cancel
                  </button>
                  <button type="submit" disabled={isRecovering} className="ppa-btn ppa-btn--primary">
                    {isRecovering ? 'Sending…' : 'Send ID'}
                  </button>
                </div>
              </form>

              <p className="ppa-note ppa-note--row ppa-mt-sm">
                <ShieldCheck size={13} strokeWidth={2} /> We never confirm whether an email is registered.
              </p>
            </div>
          </div>
        </div>
      )}
    </AuthShell>
  );
};

export default Login;
