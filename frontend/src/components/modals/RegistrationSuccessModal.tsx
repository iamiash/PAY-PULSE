import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, Copy, KeyRound, MailCheck } from 'lucide-react';

interface RegistrationSuccessModalProps {
  isOpen: boolean;
  userId: string;
  emailSent: boolean;
  email?: string;
  onClose: () => void;
}

export const RegistrationSuccessModal: React.FC<RegistrationSuccessModalProps> = ({
  isOpen,
  userId,
  emailSent,
  email,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsClosing(false);
    } else if (shouldRender) {
      setIsClosing(true);
      const timer = setTimeout(() => {
        setShouldRender(false);
        setIsClosing(false);
      }, 280);
      return () => clearTimeout(timer);
    }
  }, [isOpen, shouldRender]);

  if (!shouldRender) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(userId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleConfirmClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
    }, 280);
  };

  return (
    <div className="ppa-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="reg-success-title">
      <div
        className={`ppa-click-catcher${isClosing ? ' is-hidden' : ''}`}
        onClick={handleConfirmClose}
        aria-hidden="true"
      />
      <div className={`ppa-panel ppa-modal${isClosing ? ' is-closing' : ''}`}>
        <div className="ppa-panel__body ppa-modal__body--center">
          <span className="ppa-status-icon ppa-status-icon--ok">
            <Check size={22} strokeWidth={2.5} />
          </span>
          <h2 id="reg-success-title" className="ppa-title ppa-title--sm ppa-mt-sm">
            Account Created Successfully
          </h2>
          <p className="ppa-hint ppa-mt-xs">Your permanent PAY-PULSE User ID has been generated.</p>

          <div className="ppa-userid-box ppa-mt-sm">
            <p className="ppa-userid-box__label">
              <KeyRound size={11} strokeWidth={2.4} /> Your User ID
            </p>
            <div className="ppa-userid-box__value">{userId}</div>
            <button type="button" onClick={handleCopy} className="ppa-btn ppa-btn--ghost ppa-btn--sm ppa-mt-xs">
              {copied ? (
                <>
                  <Check size={13} strokeWidth={2.4} /> Copied
                </>
              ) : (
                <>
                  <Copy size={13} strokeWidth={2.2} /> Copy User ID
                </>
              )}
            </button>
          </div>

          <div className={`${emailSent ? 'ppa-ok-box' : 'ppa-error-box'} ppa-mt-sm ppa-text-left`}>
            <strong className="ppa-box-head">
              {emailSent ? (
                <>
                  <MailCheck size={13} strokeWidth={2.2} /> Email dispatched
                </>
              ) : (
                <>
                  <AlertTriangle size={13} strokeWidth={2.2} /> Delivery pending
                </>
              )}
            </strong>
            {emailSent
              ? "We've sent your User ID and a 6-digit verification code to your registered email."
              : 'Could not send email automatically. Please copy and save your User ID manually.'}
          </div>

          <p className="ppa-note ppa-mt-sm">This User ID is permanent and cannot be changed. Save it to log in.</p>

          <div className="ppa-form ppa-mt-sm">
            {emailSent && email && (
              <button
                type="button"
                onClick={() => navigate(`/verify-email?email=${encodeURIComponent(email)}`)}
                className="ppa-btn ppa-btn--primary ppa-btn--block"
              >
                Enter 6-Digit Verification Code
              </button>
            )}
            <button type="button" onClick={handleConfirmClose} className="ppa-btn ppa-btn--ghost ppa-btn--block">
              Continue to Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RegistrationSuccessModal;
