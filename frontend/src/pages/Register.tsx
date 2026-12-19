import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe2,
  Loader2,
  LockKeyhole,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';
import { RegistrationSuccessModal } from '../components/modals/RegistrationSuccessModal';
import { AuthShell } from '../components/auth/AuthShell';
import { AuthField } from '../components/auth/AuthField';
import { AuthSelect } from '../components/auth/AuthSelect';

const passwordRules = [
  { label: 'At least 8 characters', test: (v: string) => v.length >= 8 },
  { label: 'Uppercase and lowercase letters', test: (v: string) => /[A-Z]/.test(v) && /[a-z]/.test(v) },
  { label: 'At least one number', test: (v: string) => /\d/.test(v) },
  { label: 'At least one symbol', test: (v: string) => /[^A-Za-z0-9]/.test(v) },
];

const countries = [
  'Bangladesh', 'United States', 'United Kingdom', 'Canada', 'Australia', 'Germany', 'France', 'Italy',
  'Spain', 'Netherlands', 'Belgium', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Switzerland', 'Poland',
  'Portugal', 'Ireland', 'Austria', 'United Arab Emirates', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Oman',
  'Egypt', 'Turkey', 'Nigeria', 'Kenya', 'South Africa', 'India', 'Pakistan', 'Sri Lanka', 'Nepal',
  'Malaysia', 'Singapore', 'Indonesia', 'Thailand', 'Philippines', 'Vietnam', 'Japan', 'South Korea',
  'China', 'New Zealand', 'Brazil', 'Mexico', 'Argentina', 'Chile', 'Colombia',
];

const currencies = [
  ['BDT', 'BDT (Tk)'], ['USD', 'USD ($)'], ['EUR', 'EUR (€)'], ['GBP', 'GBP (£)'], ['CAD', 'CAD (C$)'],
  ['AUD', 'AUD (A$)'], ['INR', 'INR (₹)'], ['AED', 'AED (د.إ)'], ['JPY', 'JPY (¥)'], ['CNY', 'CNY (CN¥)'],
  ['SAR', 'SAR (SAR)'], ['MYR', 'MYR (RM)'], ['SGD', 'SGD (S$)'], ['THB', 'THB (฿)'], ['BRL', 'BRL (R$)'],
  ['ZAR', 'ZAR (R)'], ['KRW', 'KRW (₩)'], ['CHF', 'CHF (CHF)'], ['SEK', 'SEK (kr)'], ['NOK', 'NOK (kr)'],
  ['PKR', 'PKR (Rs)'], ['LKR', 'LKR (Rs)'], ['NGN', 'NGN (N)'], ['KES', 'KES (KSh)'], ['EGP', 'EGP (E)'],
  ['TRL', 'TRL (TL)'], ['MXN', 'MXN (MX$)'], ['PHP', 'PHP (P)'], ['VND', 'VND (V)'], ['IDR', 'IDR (Rp)'],
  ['QAR', 'QAR (QR)'], ['KWD', 'KWD (KD)'],
];

const normalizeDate = (value: string) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().slice(0, 10);
};

export const Register: React.FC = () => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [contactNo, setContactNo] = useState('');
  const [address, setAddress] = useState('');
  const [dob, setDob] = useState('');
  const [country, setCountry] = useState('Bangladesh');
  const [preferredCurrency, setPreferredCurrency] = useState('BDT');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [generatedUserId, setGeneratedUserId] = useState('');
  const [emailSentStatus, setEmailSentStatus] = useState(true);

  const { showToast } = useToast();
  const navigate = useNavigate();

  const ruleResults = useMemo(() => passwordRules.map((rule) => ({ ...rule, ok: rule.test(password) })), [password]);
  const passwordScore = ruleResults.filter((r) => r.ok).length;
  const passwordStrength = useMemo(() => {
    if (!password) return { label: 'Required', color: '', score: 0 };
    if (passwordScore <= 1) return { label: 'Weak', color: 'is-on-1', score: 25 };
    if (passwordScore === 2) return { label: 'Medium', color: 'is-on-2', score: 50 };
    if (passwordScore === 3) return { label: 'Strong', color: 'is-on-3', score: 75 };
    return { label: 'Enterprise Ready', color: 'is-on-4', score: 100 };
  }, [password, passwordScore]);

  const isEmailValid = useMemo(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()), [email]);
  const isPhoneValid = useMemo(
    () => !contactNo.trim() || /^(\+?88)?01[3-9]\d{8}$|^(\+?\d{1,4}[-.\s]?)?\d{6,14}$/.test(contactNo.trim()),
    [contactNo]
  );
  const isDobValid = useMemo(() => {
    if (!dob) return false;
    const selectedDate = new Date(dob);
    const today = new Date();
    if (Number.isNaN(selectedDate.getTime()) || selectedDate > today) return false;
    let age = today.getFullYear() - selectedDate.getFullYear();
    const m = today.getMonth() - selectedDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < selectedDate.getDate())) age--;
    return age >= 13;
  }, [dob]);

  const passwordMeetsBackendPolicy = passwordScore === 4;
  const passwordsMatch = Boolean(confirmPassword) && password === confirmPassword;
  const isFormValid =
    fullName.trim().length >= 2 &&
    isEmailValid &&
    isPhoneValid &&
    isDobValid &&
    passwordMeetsBackendPolicy &&
    passwordsMatch &&
    agreeTerms;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!isFormValid) {
      if (fullName.trim().length < 2) showToast('Please enter your full name.', 'error');
      else if (!isEmailValid) showToast('Please enter a valid email address.', 'error');
      else if (!isPhoneValid) showToast('Please enter a valid contact number.', 'error');
      else if (!isDobValid) showToast('Please enter a valid Date of Birth. Age must be at least 13.', 'error');
      else if (!passwordMeetsBackendPolicy) showToast('Use a stronger password: uppercase, lowercase, number and symbol.', 'error');
      else if (!passwordsMatch) showToast('Passwords do not match.', 'error');
      else if (!agreeTerms) showToast('Please accept the Terms & Privacy Policy.', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await authApi.register({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        confirm_password: confirmPassword,
        contact_no: contactNo.trim() || undefined,
        address: address.trim() || undefined,
        dob: normalizeDate(dob),
        country,
        preferred_currency: preferredCurrency,
        accept_terms: agreeTerms,
      });
      setGeneratedUserId(res.data.user_id || 'Check your email');
      setEmailSentStatus(Boolean(res.data.email_sent));
      setModalOpen(true);
      showToast('Account created successfully.', 'success');
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err, 'Registration failed. Check password policy, duplicate email, or backend logs.'), 'error');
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
    <AuthShell variant="split" width="register" scroll tone="red">
      <section className="ppa-panel" aria-labelledby="register-title">
        <div className="ppa-panel__body ppa-scroll">
          <header className="ppa-panel__header">
            <h1 id="register-title" className="ppa-title">
              Create your account
            </h1>
            <p className="ppa-subtitle">Generate your PAY-PULSE User ID and start tracking with confidence.</p>
          </header>

          <form onSubmit={handleSubmit} className="ppa-form">
            <section className="ppa-group" aria-labelledby="reg-personal-heading">
              <h2 id="reg-personal-heading" className="ppa-section-label">
                <UserRound size={13} strokeWidth={2.2} /> Personal information
              </h2>
              <div className="ppa-grid ppa-grid--2 ppa-group__grid">
                <div className="ppa-span-2">
                  <AuthField
                    id="reg-name"
                    label="Full Name"
                    value={fullName}
                    onChange={setFullName}
                    required
                    autoComplete="name"
                    icon={<UserRound size={15} strokeWidth={2} />}
                  />
                </div>
                <div className="ppa-span-2">
                  <AuthField
                    id="reg-email"
                    label="Email Address"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    required
                    autoComplete="email"
                    icon={<Mail size={15} strokeWidth={2} />}
                  />
                </div>
                <AuthField
                  id="reg-phone"
                  label="Contact Number"
                  value={contactNo}
                  onChange={setContactNo}
                  autoComplete="tel"
                  inputMode="tel"
                  icon={<Phone size={15} strokeWidth={2} />}
                />
                <AuthField
                  id="reg-dob"
                  label="Date of Birth"
                  type="date"
                  value={dob}
                  onChange={setDob}
                  required
                  icon={<CalendarDays size={15} strokeWidth={2} />}
                />
                <AuthSelect
                  id="reg-country"
                  label="Country"
                  value={country}
                  onChange={setCountry}
                  icon={<Globe2 size={15} strokeWidth={2} />}
                >
                  {countries.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </AuthSelect>
                <AuthSelect id="reg-currency" label="Preferred Currency" value={preferredCurrency} onChange={setPreferredCurrency}>
                  {currencies.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </AuthSelect>
                <div className="ppa-span-2">
                  <AuthField
                    id="reg-address"
                    label="Address (optional)"
                    value={address}
                    onChange={setAddress}
                    autoComplete="street-address"
                    icon={<MapPin size={15} strokeWidth={2} />}
                  />
                </div>
              </div>
            </section>

            <section className="ppa-group" aria-labelledby="reg-credentials-heading">
              <h2 id="reg-credentials-heading" className="ppa-section-label">
                <LockKeyhole size={13} strokeWidth={2.2} /> Account credentials
              </h2>
              <div className="ppa-grid ppa-grid--2 ppa-group__grid">
                <AuthField
                  id="reg-password"
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={setPassword}
                  required
                  autoComplete="new-password"
                  icon={<LockKeyhole size={15} strokeWidth={2} />}
                  rightSlot={passwordToggle}
                />
                <AuthField
                  id="reg-confirm-password"
                  label="Confirm Password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  required
                  autoComplete="new-password"
                  icon={<ShieldCheck size={15} strokeWidth={2} />}
                />
              </div>

              <div className="ppa-strength-block">
                <div className="ppa-row">
                  <span>Password strength</span>
                  <strong>{passwordStrength.label}</strong>
                </div>
                <div className="ppa-strength" role="meter" aria-label="Password strength" aria-valuenow={passwordScore} aria-valuemin={0} aria-valuemax={4}>
                  {[1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      className={`ppa-strength__seg${passwordScore >= i ? ` ${passwordStrength.color}` : ''}`}
                    />
                  ))}
                </div>
                <div className="ppa-rules ppa-mt-xs">
                  {ruleResults.map((rule) => (
                    <span key={rule.label} className={`ppa-rule${rule.ok ? ' is-ok' : ''}`}>
                      <CheckCircle2 size={12} strokeWidth={2.2} /> {rule.label}
                    </span>
                  ))}
                  <span className={`ppa-rule${passwordsMatch ? ' is-ok' : ''}`}>
                    <CheckCircle2 size={12} strokeWidth={2.2} />
                    {confirmPassword ? (passwordsMatch ? 'Passwords match' : 'Passwords do not match') : 'Confirm password'}
                  </span>
                </div>
              </div>
            </section>

            <label className="ppa-check ppa-terms">
              <input type="checkbox" checked={agreeTerms} onChange={(e) => setAgreeTerms(e.target.checked)} />
              <span>
                I agree to the PAY-PULSE <span className="ppa-link">Terms &amp; Privacy Policy</span>. This creates a
                normal user account only.
              </span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting || !isFormValid}
              className="ppa-btn ppa-btn--primary ppa-btn--block"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Creating account…
                </>
              ) : (
                <>
                  <Sparkles size={15} strokeWidth={2.2} /> Create Account
                </>
              )}
            </button>

            <p className="ppa-hint ppa-hint--center">
              Already have an account?{' '}
              <Link to="/login" className="ppa-link">
                Sign in
              </Link>
            </p>
          </form>
        </div>
      </section>

      <RegistrationSuccessModal
        isOpen={modalOpen}
        userId={generatedUserId}
        emailSent={emailSentStatus}
        email={email}
        onClose={() => {
          setModalOpen(false);
          navigate('/login');
        }}
      />
    </AuthShell>
  );
};

export default Register;
