import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';
import { AuthShell } from '../components/auth/AuthShell';
import { AuthField } from '../components/auth/AuthField';

/**
 * ResetPassword
 *
 * Reads `?token=` from the reset link, validates it against
 * `GET /auth/reset-password/validate`, then submits a new password to
 * `POST /auth/reset-password`. When no token is present (or the link is
 * expired/invalid) a manual token entry path is offered, preserving the
 * classic forgot-password workflow.
 */
export const ResetPassword: React.FC = () => {
  const [searchParams] = useSearchParams();
  const urlToken = searchParams.get('token') || '';
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [token, setToken] = useState<string>(urlToken);
  const [manualToken, setManualToken] = useState<string>(urlToken ? '' : '');

  const [status, setStatus] = useState<'validating' | 'ready' | 'invalid' | 'expired' | 'done'>(
    urlToken ? 'validating' : 'invalid'
  );
  const [statusMessage, setStatusMessage] = useState<string>(
    urlToken ? 'Checking your reset link...' : 'No reset token found in this link.'
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Live password strength (backend is the source of truth for the policy).
  const [strength, setStrength] = useState<{
    score: number;
    valid: boolean;
    message: string;
    suggestions: string[];
  } | null>(null);

  // ---------------------------------------------------------------- validate
  const validateToken = useCallback(async (candidate: string) => {
    if (!candidate || candidate.length < 16) {
      setStatus('invalid');
      setStatusMessage('This reset link is incomplete. Paste the full link from your email, or request a new one.');
      return;
    }
    setStatus('validating');
    setStatusMessage('Checking your reset link...');
    try {
      const res = await authApi.validateResetToken(candidate);
      setToken(candidate);
      setStatus('ready');
      setStatusMessage(res.data?.message || 'Reset link is valid. Choose a new password.');
    } catch (err: unknown) {
      const detail: string = getApiErrorMessage(err, 'This reset link is invalid or has expired.');
      const code: string = (err as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code || '';
      if (code === 'token_expired' || /expired/i.test(detail)) {
        setStatus('expired');
        setStatusMessage('This reset link has expired. Request a new one to continue.');
      } else {
        setStatus('invalid');
        setStatusMessage(detail);
      }
    }
  }, []);

  useEffect(() => {
    if (urlToken) {
      void validateToken(urlToken);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlToken]);

  // --------------------------------------------------------------- strength
  useEffect(() => {
    if (!newPassword) {
      setStrength(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await authApi.passwordStrength(newPassword);
        setStrength({
          score: res.data.score ?? 0,
          valid: Boolean(res.data.valid),
          message: res.data.message || '',
          suggestions: res.data.suggestions || [],
        });
      } catch {
        // Non-fatal: the backend re-validates on submit.
        setStrength(null);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [newPassword]);

  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const canSubmit =
    status === 'ready' &&
    newPassword.length >= 8 &&
    confirmPassword === newPassword &&
    !submitting &&
    (strength?.valid ?? true);

  // ----------------------------------------------------------------- submit
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (newPassword !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    if (newPassword.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await authApi.resetPassword({
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setStatus('done');
      setStatusMessage('Password updated. You can now sign in with your new password.');
      showToast('Password reset successful. Please sign in.', 'success');
      window.setTimeout(() => navigate('/login'), 1800);
    } catch (err: unknown) {
      const message = getApiErrorMessage(err, 'Could not reset your password. Please try again.');
      setFormError(message);
      const code: string = (err as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code || '';
      if (code === 'token_expired' || /expired|invalid/i.test(message)) {
        setStatus('expired');
        setStatusMessage(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const strengthTone = strength ? Math.min(Math.max(strength.score, 1), 4) : 0;

  const passwordToggle = (shown: boolean, onToggle: () => void, label: string) => (
    <button type="button" onClick={onToggle} className="ppa-icon-btn" aria-label={label}>
      {shown ? <EyeOff size={15} strokeWidth={2} /> : <Eye size={15} strokeWidth={2} />}
    </button>
  );

  // ------------------------------------------------------------------ render
  return (
    <AuthShell variant="centered" width="narrow" scroll tone="red">
      <section className="ppa-panel" aria-labelledby="reset-title">
        <div className="ppa-panel__body">
          <h1 id="reset-title" className="ppa-title ppa-title--sm ppa-title--center ppa-block-head">
            Password Reset
          </h1>

          {/* ---------------------------------------------------- validating */}
          {status === 'validating' && (
            <div className="ppa-state-block ppa-form">
              <div className="ppa-spinner" />
              <p className="ppa-hint">{statusMessage}</p>
            </div>
          )}

          {/* ---------------------------------------------------------- done */}
          {status === 'done' && (
            <div className="ppa-state-block ppa-form">
              <span className="ppa-status-icon ppa-status-icon--ok">
                <ShieldCheck size={22} strokeWidth={2} />
              </span>
              <h2 className="ppa-title ppa-title--sm">Password Updated</h2>
              <p className="ppa-hint">{statusMessage}</p>
              <button onClick={() => navigate('/login')} className="ppa-btn ppa-btn--primary ppa-btn--block">
                Continue to Login
              </button>
            </div>
          )}

          {/* ------------------------------------------ invalid / expired */}
          {(status === 'invalid' || status === 'expired') && (
            <div className="ppa-form">
              <div className="ppa-state-head">
                <span
                  className={`ppa-status-icon ${status === 'expired' ? 'ppa-status-icon--warn' : 'ppa-status-icon--err'}`}
                >
                  {status === 'expired' ? <AlertTriangle size={22} strokeWidth={2} /> : <XCircle size={22} strokeWidth={2} />}
                </span>
                <h2 className={`ppa-title ppa-title--sm ppa-mt-sm ${status === 'expired' ? 'ppa-title--warn' : 'ppa-title--err'}`}>
                  {status === 'expired' ? 'Reset Link Expired' : 'Invalid Reset Link'}
                </h2>
                <p className="ppa-hint ppa-mt-xs">{statusMessage}</p>
              </div>

              {/* Manual token fallback — preserves the classic step-2 flow */}
              <div className="ppa-group">
                <h3 className="ppa-section-label">Have a reset token?</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void validateToken(manualToken);
                  }}
                  className="ppa-form ppa-group__grid"
                >
                  <AuthField
                    id="manual-token"
                    label="Paste token from your email"
                    value={manualToken}
                    onChange={(v) => setManualToken(v.trim())}
                    mono
                    icon={<KeyRound size={15} strokeWidth={2} />}
                  />
                  <button
                    type="submit"
                    disabled={!manualToken}
                    className="ppa-btn ppa-btn--primary ppa-btn--block"
                  >
                    Use This Token
                  </button>
                </form>
              </div>

              <div className="ppa-grid ppa-grid--2">
                <button onClick={() => navigate('/forgot-password')} className="ppa-btn ppa-btn--ghost">
                  Request New Link
                </button>
                <button onClick={() => navigate('/login')} className="ppa-btn ppa-btn--ghost">
                  Back to Login
                </button>
              </div>
            </div>
          )}

          {/* --------------------------------------------------------- ready */}
          {status === 'ready' && (
            <form onSubmit={handleSubmit} className="ppa-form">
              <div className="ppa-state-head">
                <span className="ppa-status-icon ppa-status-icon--info">
                  <KeyRound size={22} strokeWidth={2} />
                </span>
                <h2 className="ppa-title ppa-title--sm ppa-mt-sm">Choose a New Password</h2>
                <p className="ppa-hint ppa-mt-xs">{statusMessage}</p>
              </div>

              <AuthField
                id="reset-new-password"
                label="New password"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                icon={<KeyRound size={15} strokeWidth={2} />}
                rightSlot={passwordToggle(showPassword, () => setShowPassword((v) => !v), 'Show password')}
              />

              {strength && (
                <div className="ppa-strength-block">
                  <div className="ppa-strength" role="meter" aria-label="Password strength" aria-valuenow={strength.score} aria-valuemin={0} aria-valuemax={4}>
                    {[1, 2, 3, 4].map((i) => (
                      <span key={i} className={`ppa-strength__seg${strength.score >= i ? ` is-on-${strengthTone}` : ''}`} />
                    ))}
                  </div>
                  <p className={`ppa-note ${strength.valid ? 'ppa-note--ok' : 'ppa-note--warn'}`}>
                    {strength.message}
                  </p>
                  {strength.suggestions.length > 0 && (
                    <ul className="ppa-suggestions">
                      {strength.suggestions.slice(0, 3).map((s) => (
                        <li key={s} className="ppa-rule">
                          {s}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <AuthField
                id="reset-confirm-password"
                label="Confirm password"
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
                icon={<ShieldCheck size={15} strokeWidth={2} />}
                rightSlot={passwordToggle(showConfirm, () => setShowConfirm((v) => !v), 'Show confirm password')}
              />

              {mismatch && <p className="ppa-error-box">Passwords do not match.</p>}
              {formError && <div className="ppa-error-box">{formError}</div>}

              <button type="submit" disabled={!canSubmit} className="ppa-btn ppa-btn--primary ppa-btn--block">
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" /> Updating…
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} strokeWidth={2.2} /> Update Password
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('/login')}
                className="ppa-btn ppa-btn--ghost ppa-btn--block"
              >
                <ArrowLeft size={14} strokeWidth={2.2} /> Back to Login
              </button>
            </form>
          )}
        </div>
      </section>
    </AuthShell>
  );
};

export default ResetPassword;
