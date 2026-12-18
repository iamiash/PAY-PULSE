import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';

type VerifyStatus = 'loading' | 'code-form' | 'success' | 'expired' | 'invalid';

export const VerifyEmail: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const newEmail = searchParams.get('new_email');
  const emailParam = searchParams.get('email');

  const [status, setStatus] = useState<VerifyStatus>('loading');
  const [message, setMessage] = useState('Verifying your email...');
  const [email, setEmail] = useState(emailParam || '');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resent, setResent] = useState(false);
  const navigate = useNavigate();
  const { showToast } = useToast();

  // Link mode (?token=...) verifies immediately; code mode (?email=...) shows the 6-digit form.
  useEffect(() => {
    if (token) {
      authApi
        .verifyEmail(token, newEmail || undefined)
        .then((res) => {
          setStatus('success');
          setMessage(res.data.message || 'Your PAY-PULSE account is now verified.');
        })
        .catch((err) => {
          const detail = getApiErrorMessage(err, '');
          if (detail.includes('expired')) {
            setStatus('expired');
            setMessage('Verification link expired.');
          } else {
            setStatus('invalid');
            setMessage('Invalid verification link.');
          }
        });
      return;
    }
    if (emailParam) {
      setEmail(emailParam);
      setStatus('code-form');
      return;
    }
    setStatus('invalid');
    setMessage('Invalid verification link.');
  }, [token, newEmail, emailParam]);

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || code.length !== 6 || !email) return;
    setSubmitting(true);
    try {
      const res = await authApi.verifyEmailByCode(email.trim().toLowerCase(), code.trim());
      setStatus('success');
      setMessage(res.data.message || 'Your PAY-PULSE account is now verified.');
    } catch (err) {
      setStatus('invalid');
      setMessage(getApiErrorMessage(err, 'This verification code is invalid or has expired.'));
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    if (submitting || !email) return;
    setSubmitting(true);
    try {
      const res = await authApi.resendVerification(email.trim().toLowerCase());
      setResent(true);
      showToast(res.data.message, 'success');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Unable to resend the code.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 auth-bg-wrapper">
      <div className="glass-card-lighter-zenta p-6 rounded-2xl w-full max-w-[360px] text-center space-y-4 relative overflow-hidden">

        <div>
          <Link to="/">
            <h1 className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#FFD89B] via-[#FECB6E] to-[#19547B]">
              PAYPULSE
            </h1>
          </Link>
          <p className="text-[10px] text-[#FFD89B]">Email Verification Portal</p>
        </div>

        <div className="py-4 space-y-3">
          {status === 'loading' && (
            <div className="space-y-3">
              <div className="w-10 h-10 border-2 border-[#FECB6E] border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-white/80">Verifying your email...</p>
            </div>
          )}

          {status === 'code-form' && (
            <form onSubmit={submitCode} className="space-y-3">
              <p className="text-[11px] text-[#B8B8AC] leading-relaxed">
                Enter the 6-digit code we e-mailed to
                <span className="text-[#FECB6E] font-bold block break-all">{email}</span>
              </p>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                autoFocus
                aria-label="6-digit verification code"
                className="w-full text-center font-mono text-2xl tracking-[0.5em] font-black py-3 rounded-xl bg-[#141620]/90 border border-white/10 text-white placeholder:text-white/20 focus:border-[#FECB6E] outline-none"
              />
              <button
                type="submit"
                disabled={submitting || code.length !== 6}
                className="w-full py-2.5 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-amber disabled:opacity-50"
              >
                {submitting ? 'Verifying...' : 'Verify Code'}
              </button>
              <button
                type="button"
                onClick={resend}
                disabled={submitting}
                className="w-full py-2 text-[11px] font-bold text-[#B8B8AC] hover:text-[#FECB6E] transition disabled:opacity-50"
              >
                {resent ? 'Code re-sent - check your inbox' : 'Resend code'}
              </button>
            </form>
          )}

          {status === 'success' && (
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                ✓
              </div>
              <h2 className="text-base font-bold text-white">✓ Email Verified</h2>
              <p className="text-xs text-[#B8B8AC]">{message}</p>
            </div>
          )}

          {status === 'expired' && (
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/40 flex items-center justify-center mx-auto text-amber-400">
                ⚠
              </div>
              <h2 className="text-base font-bold text-amber-300">Verification Expired</h2>
              <p className="text-xs text-[#B8B8AC]">{message}</p>
            </div>
          )}

          {status === 'invalid' && (
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/40 flex items-center justify-center mx-auto text-rose-400">
                ✕
              </div>
              <h2 className="text-base font-bold text-rose-300">Invalid Code or Link</h2>
              <p className="text-xs text-[#B8B8AC]">{message}</p>
            </div>
          )}
        </div>

        <div className="pt-2">
          {status === 'code-form' ? (
            <button
              onClick={() => navigate('/login')}
              className="w-full py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-cyan"
            >
              Back to Login
            </button>
          ) : status === 'expired' ? (
            <button
              onClick={() => navigate('/login')}
              className="w-full py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-amber"
            >
              Send New Verification Email
            </button>
          ) : (
            <button
              onClick={() => navigate('/login')}
              className="w-full py-2 rounded-lg btn-3d-jupiter-sm text-xs font-bold uppercase btn-outline-cyan"
            >
              Continue to Login
            </button>
          )}
        </div>
      </div>
    </div>
  );
};