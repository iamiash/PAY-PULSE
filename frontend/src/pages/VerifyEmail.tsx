import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, MailCheck, RefreshCw, XCircle } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';
import { AuthShell } from '../components/auth/AuthShell';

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

  const statusIcon = {
    loading: null,
    success: <span className="ppa-status-icon ppa-status-icon--ok"><CheckCircle2 size={22} strokeWidth={2} /></span>,
    expired: <span className="ppa-status-icon ppa-status-icon--warn"><AlertTriangle size={22} strokeWidth={2} /></span>,
    invalid: <span className="ppa-status-icon ppa-status-icon--err"><XCircle size={22} strokeWidth={2} /></span>,
    'code-form': <span className="ppa-status-icon ppa-status-icon--info"><MailCheck size={22} strokeWidth={2} /></span>,
  } as const;

  const statusTitle = {
    loading: 'Verifying',
    success: 'Email Verified',
    expired: 'Verification Expired',
    invalid: 'Invalid Code or Link',
    'code-form': 'Check Your Email',
  } as const;

  return (
    <AuthShell variant="centered" width="narrow">
      <section className="ppa-panel" aria-labelledby="verify-title">
        <div className="ppa-panel__body">
          <header className="ppa-panel__header ppa-state-head">
            <h1 id="verify-title" className="ppa-title ppa-title--sm">
              Email Verification
            </h1>
            <p className="ppa-subtitle">Confirm your email address to activate your account.</p>
          </header>

          <div className="ppa-state-block ppa-form">
            {status === 'loading' && (
              <>
                <div className="ppa-spinner" />
                <p className="ppa-hint">{message}</p>
              </>
            )}

            {status === 'code-form' && (
              <form onSubmit={submitCode} className="ppa-form">
                <div className="ppa-state-head">
                  {statusIcon['code-form']}
                  <p className="ppa-hint ppa-mt-sm">
                    Enter the 6-digit code we e-mailed to
                    <span className="ppa-link ppa-mt-xs ppa-break">{email}</span>
                  </p>
                </div>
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
                  className="ppa-otp"
                />
                <button type="submit" disabled={submitting || code.length !== 6} className="ppa-btn ppa-btn--primary ppa-btn--block">
                  {submitting ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> Verifying…
                    </>
                  ) : (
                    'Verify Code'
                  )}
                </button>
                <button type="button" onClick={resend} disabled={submitting} className="ppa-btn ppa-btn--ghost ppa-btn--block">
                  <RefreshCw size={14} strokeWidth={2.2} />
                  {resent ? 'Code re-sent — check your inbox' : 'Resend code'}
                </button>
              </form>
            )}

            {status !== 'loading' && status !== 'code-form' && (
              <div className="ppa-form">
                <div className="ppa-state-head">
                  {statusIcon[status]}
                  <h2
                    className={`ppa-title ppa-title--sm ppa-mt-sm ${
                      status === 'success' ? '' : status === 'expired' ? 'ppa-title--warn' : 'ppa-title--err'
                    }`}
                  >
                    {statusTitle[status]}
                  </h2>
                  <p className="ppa-hint ppa-mt-xs">{message}</p>
                </div>
                {status === 'expired' && (
                  <button onClick={() => navigate('/login')} className="ppa-btn ppa-btn--primary ppa-btn--block">
                    Send New Verification Email
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            onClick={() => navigate('/login')}
            className="ppa-btn ppa-btn--ghost ppa-btn--block"
          >
            {status === 'code-form' ? 'Back to Login' : 'Continue to Login'}
          </button>
        </div>
      </section>
    </AuthShell>
  );
};

export default VerifyEmail;
