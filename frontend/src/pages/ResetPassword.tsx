import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { KeyRound, Eye, EyeOff, ShieldCheck, ArrowLeft } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';

/**
 * ResetPassword
 *
 * FIX (audit 1.6): `email_service.py` builds reset links at
 * `{FRONTEND_URL}/reset-password?token=...` but no such route existed, so every
 * "Forgot password" email dead-ended on the NotFound page. Users had to copy the
 * token by hand into the manual field on the ForgotPassword page.
 *
 * This page:
 *   1. Reads `?token=` from the link.
 *   2. Validates it against `GET /auth/reset-password/validate` before showing
 *      the form (that endpoint existed but was never called).
 *   3. Shows a strength-checked password form (uses `POST /auth/password-strength`).
 *   4. Submits to `POST /auth/reset-password` and redirects to /login.
 *
 * If someone lands here with no token they are offered the manual-token entry
 * path, so the old ForgotPassword workflow keeps working.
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
    urlToken ? 'Checking your reset link...' : 'No code in this link - enter your 6-digit code below.'
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Live password strength (backend is the source of truth for the policy).
  const [strength, setStrength] = useState<{ score: number; valid: boolean; message: string; suggestions: string[] } | null>(
    null
  );

  // ---------------------------------------------------------------- validate
  const validateToken = useCallback(
    async (candidate: string) => {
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
      } catch (err: any) {
        const detail: string = getApiErrorMessage(err, 'This reset link is invalid or has expired.');
        const code: string = err?.response?.data?.error?.code || '';
        if (code === 'token_expired' || /expired/i.test(detail)) {
          setStatus('expired');
          setStatusMessage('This reset link has expired. Request a new one to continue.');
        } else {
          setStatus('invalid');
          setStatusMessage(detail);
        }
      }
    },
    []
  );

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
    } catch (err: any) {
      const message = getApiErrorMessage(err, 'Could not reset your password. Please try again.');
      setFormError(message);
      // A reused/consumed token means the link is spent - surface that state.
      const code: string = err?.response?.data?.error?.code || '';
      if (code === 'token_expired' || /expired|invalid/i.test(message)) {
        setStatus('expired');
        setStatusMessage(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const strengthColor = (score: number) => {
    if (score >= 4) return 'bg-emerald-400';
    if (score === 3) return 'bg-[#FECB6E]';
    if (score === 2) return 'bg-amber-500';
    return 'bg-rose-500';
  };

  // ------------------------------------------------------------------ render
  return (
    <div className="min-h-screen flex items-center justify-center p-4 auth-bg-wrapper">
      <div className="glass-card-lighter-zenta p-6 rounded-2xl w-full max-w-[400px] text-center space-y-4 relative overflow-hidden">
        <div>
          <Link to="/">
            <h1 className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#FFD89B] via-[#FECB6E] to-[#19547B]">
              PAYPULSE
            </h1>
          </Link>
          <p className="text-[10px] text-[#FFD89B]">Password Reset Portal</p>
        </div>

        {/* ------------------------------------------------ validating */}
        {status === 'validating' && (
          <div className="py-4 space-y-3">
            <div className="w-10 h-10 border-2 border-[#FECB6E] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-white/80">{statusMessage}</p>
          </div>
        )}

        {/* ----------------------------------------------------- done */}
        {status === 'done' && (
          <div className="py-4 space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-white">Password Updated</h2>
            <p className="text-xs text-[#B8B8AC]">{statusMessage}</p>
            <button
              onClick={() => navigate('/login')}
              className="w-full py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-cyan"
            >
              Continue to Login
            </button>
          </div>
        )}

        {/* --------------------------------------------- invalid / expired */}
        {(status === 'invalid' || status === 'expired') && (
          <div className="py-4 space-y-3">
            <div
              className={`w-12 h-12 rounded-full border flex items-center justify-center mx-auto ${
                status === 'expired'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-400'
                  : 'bg-rose-500/10 border-rose-500/40 text-rose-400'
              }`}
            >
              {status === 'expired' ? '⚠' : '✕'}
            </div>
            <h2 className={`text-base font-bold ${status === 'expired' ? 'text-amber-300' : 'text-rose-300'}`}>
              {status === 'expired' ? 'Reset Code Expired' : 'Enter Your Reset Code'}
            </h2>
            <p className="text-xs text-[#B8B8AC]">{statusMessage}</p>

            {/* Manual token fallback - preserves the old ForgotPassword step-2 flow */}
            <div className="space-y-2 pt-1 text-left">
              <label className="text-[10px] font-bold uppercase tracking-wide text-[#B8B8AC]">
                Have a reset code? Enter it here
              </label>
              <input
                type="text"
                value={manualToken}
                inputMode="numeric" maxLength={6} onChange={(e) => setManualToken(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code from your email"
                className="w-full bg-[#141620] text-xs font-semibold text-white px-3 py-2 rounded-lg border border-[#CBA378]/20 focus:outline-none focus:border-[#FECB6E] transition"
              />
              <button
                type="button"
                disabled={!manualToken}
                onClick={() => void validateToken(manualToken)}
                className="w-full py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-amber disabled:opacity-40"
              >
                Use This Code
              </button>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => navigate('/forgot-password')}
                className="flex-1 py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-amber"
              >
                Request New Code
              </button>
              <button
                onClick={() => navigate('/login')}
                className="flex-1 py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-cyan"
              >
                Back to Login
              </button>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------ ready */}
        {status === 'ready' && (
          <form onSubmit={handleSubmit} className="py-2 space-y-3 text-left">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-full bg-[#FECB6E]/10 border border-[#FECB6E]/40 flex items-center justify-center mx-auto text-[#FECB6E]">
                <KeyRound className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-white">Choose a New Password</h2>
              <p className="text-[10px] text-[#B8B8AC]">{statusMessage}</p>
            </div>

            {/* new password */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wide text-[#B8B8AC]">New Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Minimum 8 characters"
                  className="w-full bg-[#141620] text-xs font-semibold text-white px-3 py-2.5 rounded-lg border border-[#CBA378]/20 focus:outline-none focus:border-[#FECB6E] transition pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#B8B8AC] hover:text-[#FECB6E] transition"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* strength meter */}
              {strength && (
                <div className="space-y-1 pt-1">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((i) => (
                      <span
                        key={i}
                        className={`h-1 flex-1 rounded-full ${
                          strength.score >= i ? strengthColor(strength.score) : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`text-[10px] ${strength.valid ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {strength.message}
                  </p>
                  {strength.suggestions.length > 0 && (
                    <ul className="text-[10px] text-[#B8B8AC] list-disc list-inside space-y-0.5">
                      {strength.suggestions.slice(0, 3).map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* confirm */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wide text-[#B8B8AC]">Confirm Password</label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  className={`w-full bg-[#141620] text-xs font-semibold text-white px-3 py-2.5 rounded-lg border transition pr-10 focus:outline-none ${
                    mismatch ? 'border-rose-500/60 focus:border-rose-500' : 'border-[#CBA378]/20 focus:border-[#FECB6E]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#B8B8AC] hover:text-[#FECB6E] transition"
                  aria-label={showConfirm ? 'Hide password' : 'Show password'}
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {mismatch && <p className="text-[10px] text-rose-400">Passwords do not match.</p>}
            </div>

            {formError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2">
                <p className="text-[11px] text-rose-300">{formError}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full py-2.5 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-cyan disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? 'Updating Password...' : 'Update Password'}
            </button>

            <button
              type="button"
              onClick={() => navigate('/login')}
              className="w-full flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase text-[#B8B8AC] hover:text-[#FECB6E] transition"
            >
              <ArrowLeft className="w-3 h-3" /> Back to Login
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ResetPassword;
