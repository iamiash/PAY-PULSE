import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, CheckCircle2, Eye, EyeOff, Globe2, Loader2, LockKeyhole, Mail, MapPin, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage } from '../api/errors';
import { useToast } from '../context/ToastContext';
import { RegistrationSuccessModal } from '../components/modals/RegistrationSuccessModal';

const passwordRules = [
  { label: 'At least 8 characters', test: (v: string) => v.length >= 8 },
  { label: 'Uppercase and lowercase letters', test: (v: string) => /[A-Z]/.test(v) && /[a-z]/.test(v) },
  { label: 'At least one number', test: (v: string) => /\d/.test(v) },
  { label: 'At least one symbol', test: (v: string) => /[^A-Za-z0-9]/.test(v) },
];

type FloatingFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  icon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  onFocus?: () => void;
  onBlur?: () => void;
};

type FloatingSelectProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
};

const fieldBase =
  'relative h-10 rounded-lg border border-[#E4E7EC] bg-white transition-all duration-150 focus-within:border-[#0C22DF] focus-within:shadow-[0_0_0_3px_rgba(12,34,223,.10)]';

const labelRest = 'text-[12px] font-medium text-[#98A2B3]';
const labelFloat =
  'peer-focus:top-0 peer-focus:left-3 peer-focus:text-[10px] peer-focus:font-semibold peer-focus:text-[#667085] peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:left-3 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-semibold peer-[:not(:placeholder-shown)]:text-[#667085]';

const normalizeDate = (value: string) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().slice(0, 10);
};

const FloatingField: React.FC<FloatingFieldProps> = ({ id, label, value, onChange, type = 'text', required, autoComplete, icon, rightSlot, onFocus, onBlur }) => (
  <div className={fieldBase}>
    {icon && <div className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[#98A2B3]">{icon}</div>}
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
      className={`peer h-full w-full rounded-lg border-0 bg-transparent ${icon ? 'pl-9' : 'pl-3.5'} pr-10 text-[13px] font-medium text-[#101828] outline-none ring-0 placeholder-transparent shadow-none focus:outline-none focus:ring-0`}
    />
    <label htmlFor={id} className={`pointer-events-none absolute top-1/2 -translate-y-1/2 rounded bg-white px-1 transition-all duration-150 ease-out ${icon ? 'left-9' : 'left-3.5'} ${labelRest} ${labelFloat}`}>
      {label}
    </label>
    {rightSlot}
  </div>
);

const FloatingSelect: React.FC<FloatingSelectProps> = ({ id, label, value, onChange, icon, children }) => (
  <div className={fieldBase}>
    {icon && <div className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[#98A2B3]">{icon}</div>}
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-full w-full cursor-pointer appearance-none rounded-lg border-0 bg-transparent ${icon ? 'pl-9' : 'pl-3.5'} pr-8 text-[13px] font-medium text-[#101828] outline-none ring-0 focus:outline-none focus:ring-0`}
    >
      {children}
    </select>
    <label htmlFor={id} className="pointer-events-none absolute left-3 top-0 z-20 -translate-y-1/2 rounded bg-white px-1 text-[10px] font-semibold text-[#667085]">
      {label}
    </label>
    <svg className="pointer-events-none absolute right-3 top-1/2 h-3 w-3 -translate-y-1/2 text-[#98A2B3]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  </div>
);

const SectionTitle: React.FC<{ icon: React.ReactNode; children: React.ReactNode }> = ({ icon, children }) => (
  <div className="pp-section-title mb-2.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.14em] text-[#667085]">
    {icon}
    {children}
  </div>
);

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
  const [isFocused, setIsFocused] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [generatedUserId, setGeneratedUserId] = useState('');
  const [emailSentStatus, setEmailSentStatus] = useState(true);

  const { showToast } = useToast();
  const navigate = useNavigate();

  const ruleResults = useMemo(() => passwordRules.map((rule) => ({ ...rule, ok: rule.test(password) })), [password]);
  const passwordScore = ruleResults.filter((r) => r.ok).length;
  const passwordStrength = useMemo(() => {
    if (!password) return { label: 'Required', color: 'bg-[#E4E7EC]', score: 0 };
    if (passwordScore <= 1) return { label: 'Weak', color: 'bg-[#F04438]', score: 25 };
    if (passwordScore === 2) return { label: 'Medium', color: 'bg-[#F79009]', score: 50 };
    if (passwordScore === 3) return { label: 'Strong', color: 'bg-[#0E93A6]', score: 75 };
    return { label: 'Enterprise Ready', color: 'bg-[#12B76A]', score: 100 };
  }, [password, passwordScore]);

  const isEmailValid = useMemo(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()), [email]);
  const isPhoneValid = useMemo(() => !contactNo.trim() || /^(\+?88)?01[3-9]\d{8}$|^(\+?\d{1,4}[-.\s]?)?\d{6,14}$/.test(contactNo.trim()), [contactNo]);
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
  const isFormValid = fullName.trim().length >= 2 && isEmailValid && isPhoneValid && isDobValid && passwordMeetsBackendPolicy && passwordsMatch && agreeTerms;
  const focusProps = { onFocus: () => setIsFocused(true), onBlur: () => setIsFocused(false) };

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
    } catch (err: any) {
      showToast(getApiErrorMessage(err, 'Registration failed. Check password policy, duplicate email, or backend logs.'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className={`relative min-h-screen overflow-hidden auth-bg-wrapper pp-auth-nextgen ${isFocused ? 'is-focused' : ''}`}>
      <div className="pointer-events-none absolute inset-0 pp-auth-orb-grid" />
      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-5">
        <section className="pp-auth-card pp-fade-up mx-auto w-full max-w-[560px] rounded-[14px] p-6">
          <div className="mb-5 text-center">
            <Link to="/" className="pp-brand inline-block text-[20px] font-bold tracking-[.3em] text-[#101828] transition hover:text-[#0C22DF]">
              PAY-PULSE
            </Link>
            <p className="pp-tagline mt-2 text-[9px] font-medium uppercase tracking-[.12em] text-[#98A2B3]">
              Advanced Subscription Management Intelligence
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <SectionTitle icon={<UserRound className="h-3.5 w-3.5" />}>Personal Information</SectionTitle>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <FloatingField id="reg-name" label="Full Name" value={fullName} onChange={setFullName} required autoComplete="name" icon={<UserRound className="h-3.5 w-3.5" />} {...focusProps} />
                </div>
                <div className="sm:col-span-2">
                  <FloatingField id="reg-email" label="Email Address" type="email" value={email} onChange={setEmail} required autoComplete="email" icon={<Mail className="h-3.5 w-3.5" />} {...focusProps} />
                </div>
                <FloatingField id="reg-phone" label="Contact Number" value={contactNo} onChange={setContactNo} autoComplete="tel" icon={<Phone className="h-3.5 w-3.5" />} {...focusProps} />
                <FloatingField id="reg-dob" label="Date of Birth" type="date" value={dob} onChange={setDob} required icon={<CalendarDays className="h-3.5 w-3.5" />} {...focusProps} />
                <FloatingSelect id="reg-country" label="Country" value={country} onChange={setCountry} icon={<Globe2 className="h-3.5 w-3.5" />}>
                  <option>Bangladesh</option>
                </FloatingSelect>
                <FloatingSelect id="reg-currency" label="Preferred Currency" value={preferredCurrency} onChange={setPreferredCurrency}>
                  <option value="BDT">BDT (Tk)</option>
                </FloatingSelect>
                <div className="sm:col-span-2">
                  <FloatingField id="reg-address" label="Address Optional" value={address} onChange={setAddress} autoComplete="street-address" icon={<MapPin className="h-3.5 w-3.5" />} {...focusProps} />
                </div>
              </div>
            </div>

            <div className="border-t border-[#EFF1F5] pt-3.5">
              <SectionTitle icon={<LockKeyhole className="h-3.5 w-3.5" />}>Account Credentials</SectionTitle>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <FloatingField
                  id="reg-password"
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={setPassword}
                  required
                  autoComplete="new-password"
                  icon={<LockKeyhole className="h-3.5 w-3.5" />}
                  {...focusProps}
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
                <FloatingField
                  id="reg-confirm-password"
                  label="Confirm Password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  required
                  autoComplete="new-password"
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  {...focusProps}
                />
              </div>
              <div className="mt-2.5 space-y-1.5">
                <div className="flex justify-between text-[10px] font-medium">
                  <span className="text-[#98A2B3]">Password Strength</span>
                  <span className="text-[#475467]">{passwordStrength.label}</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-[#EFF1F5]">
                  <div className={`h-full transition-all duration-300 ${passwordStrength.color}`} style={{ width: `${passwordStrength.score}%` }} />
                </div>
                <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                  {ruleResults.map((rule) => (
                    <span key={rule.label} className={`flex items-center gap-1.5 text-[10px] font-medium ${rule.ok ? 'text-[#12B76A]' : 'text-[#98A2B3]'}`}>
                      <CheckCircle2 className="h-3 w-3" /> {rule.label}
                    </span>
                  ))}
                  <span className={`flex items-center gap-1.5 text-[10px] font-medium ${passwordsMatch ? 'text-[#12B76A]' : 'text-[#98A2B3]'}`}>
                    <CheckCircle2 className="h-3 w-3" /> {confirmPassword ? (passwordsMatch ? 'Password matched' : 'Password does not match') : 'Confirm password'}
                  </span>
                </div>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-[11px] text-[#667085]">
              <input
                type="checkbox"
                checked={agreeTerms}
                onChange={(e) => setAgreeTerms(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-[#D0D5DD] accent-[#0C22DF]"
              />
              <span>
                I agree to the <span className="font-semibold text-[#0C22DF] underline">PAY-PULSE Terms &amp; Privacy Policy</span>. This creates a normal user account only.
              </span>
            </label>

            <button type="submit" disabled={isSubmitting || !isFormValid} className="pp-premium-submit w-full">
              {isSubmitting ? 'Signing up...' : 'Sign Up'}
            </button>

            <p className="text-center text-[11px] font-medium text-[#98A2B3]">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-[#0C22DF] transition hover:text-[#0A1CB8]">
                Sign in
              </Link>
            </p>
          </form>
        </section>
      </div>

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
    </div>
  );
};

export default Register;