import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Loader2, Mail, Send } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';
import { AuthShell } from '../components/auth/AuthShell';
import { AuthField } from '../components/auth/AuthField';

export const ForgotPassword: React.FC = () => {
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { showToast } = useToast();
  const navigate = useNavigate();

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    try {
      setIsSubmitting(true);
      const res = await authApi.forgotPassword({ email: email.trim().toLowerCase() });
      showToast(res.data.message, 'info');
      setStep(2);
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err, 'Unable to send the reset link.'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (newPassword !== confirmPassword) {
      showToast('Passwords do not match.', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      await authApi.resetPassword({
        email: email.trim().toLowerCase(),
        reset_token: resetToken.trim(),
        new_password: newPassword,
      });
      showToast('Password reset successful! Please login.', 'success');
      navigate('/login');
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err, 'Failed to reset password'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword((prev) => !prev)}
      className="ppa-icon-btn"
      aria-label={showPassword ? 'Hide password' : 'Show password'}
    >
      {showPassword ? <EyeOff size={15} strokeWidth={2} /> : <Eye size={15} strokeWidth={2} />}
    </button>
  );

  return (
    <AuthShell variant="centered" width="narrow" tone="red">
      <section className="ppa-panel" aria-labelledby="forgot-title">
        <div className="ppa-panel__body">
          <div className="ppa-steps" aria-label={`Step ${step} of 2`}>
            <span className={`ppa-steps__item${step === 1 ? ' is-active' : ' is-done'}`}>
              <span className="ppa-steps__dot">{step === 2 ? '✓' : '1'}</span> Email
            </span>
            <span className="ppa-steps__bar" />
            <span className={`ppa-steps__item${step === 2 ? ' is-active' : ''}`}>
              <span className="ppa-steps__dot">2</span> New password
            </span>
          </div>

          <header className="ppa-panel__header">
            <h1 id="forgot-title" className="ppa-title ppa-title--sm ppa-title--center">
              Reset your password
            </h1>
            <p className="ppa-subtitle ppa-hint--center">
              {step === 1
                ? 'Enter your registered email and we will send you a reset token.'
                : 'Enter the token from your email (valid for 3 minutes) and choose a new password.'}
            </p>
          </header>

          {step === 1 ? (
            <form onSubmit={handleForgot} className="ppa-form">
              <AuthField
                id="forgot-email"
                label="Registered email"
                type="email"
                value={email}
                onChange={setEmail}
                required
                autoComplete="email"
                icon={<Mail size={15} strokeWidth={2} />}
              />
              <button type="submit" disabled={isSubmitting} className="ppa-btn ppa-btn--primary ppa-btn--block">
                {isSubmitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" /> Sending link…
                  </>
                ) : (
                  <>
                    <Send size={15} strokeWidth={2.2} /> Send Reset Link
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleReset} className="ppa-form">
              <AuthField
                id="forgot-token"
                label="Reset token"
                value={resetToken}
                onChange={setResetToken}
                required
                mono
                autoComplete="one-time-code"
                icon={<KeyRound size={15} strokeWidth={2} />}
              />
              <AuthField
                id="forgot-new-password"
                label="New password"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={setNewPassword}
                required
                autoComplete="new-password"
                icon={<KeyRound size={15} strokeWidth={2} />}
                rightSlot={passwordToggle}
              />
              <AuthField
                id="forgot-confirm-password"
                label="Confirm password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={setConfirmPassword}
                required
                autoComplete="new-password"
                icon={<KeyRound size={15} strokeWidth={2} />}
              />
              <button type="submit" disabled={isSubmitting} className="ppa-btn ppa-btn--primary ppa-btn--block">
                {isSubmitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" /> Updating password…
                  </>
                ) : (
                  'Reset Password'
                )}
              </button>
            </form>
          )}

          <p className="ppa-hint ppa-hint--center ppa-mt-sm">
            <Link to="/login" className="ppa-link">
              ← Back to Login
            </Link>
          </p>
        </div>
      </section>
    </AuthShell>
  );
};

export default ForgotPassword;
