import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, CheckCircle2, Eye, EyeOff, Globe2, Loader2, LockKeyhole, Mail, MapPin, Phone, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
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

type Accent = 'amber' | 'cyan' | 'emerald' | 'violet' | 'rose';

type FloatingFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  accent: Accent;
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
  accent: Accent;
  icon?: React.ReactNode;
  children: React.ReactNode;
};

const accentMap: Record<Accent, string> = {
  amber: 'focus-within:border-[#FECB6E] focus-within:shadow-[0_0_0_1px_rgba(254,203,110,.55),0_0_28px_rgba(254,203,110,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  cyan: 'focus-within:border-[#38BDF8] focus-within:shadow-[0_0_0_1px_rgba(56,189,248,.55),0_0_28px_rgba(56,189,248,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  emerald: 'focus-within:border-[#10B981] focus-within:shadow-[0_0_0_1px_rgba(16,185,129,.55),0_0_28px_rgba(16,185,129,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  violet: 'focus-within:border-[#A78BFA] focus-within:shadow-[0_0_0_1px_rgba(167,139,250,.55),0_0_28px_rgba(167,139,250,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
  rose: 'focus-within:border-[#FB7185] focus-within:shadow-[0_0_0_1px_rgba(251,113,133,.55),0_0_28px_rgba(251,113,133,.16),inset_0_2px_8px_rgba(0,0,0,.5)]',
};

const normalizeDate = (value: string) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().slice(0, 10);
};

const FloatingField: React.FC<FloatingFieldProps> = ({ id, label, value, onChange, type = 'text', required, autoComplete, accent, icon, rightSlot, onFocus, onBlur }) => (
  <div className={`relative h-10 rounded-2xl border border-white/12 bg-[#070B14]/90 ${accentMap[accent]} transition-all duration-300`}>
    {icon && <div className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[#FECB6E]">{icon}</div>}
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
      className={`peer h-full w-full rounded-2xl border-0 bg-transparent ${icon ? 'pl-10' : 'pl-4'} pr-11 text-[12px] font-bold text-white outline-none ring-0 placeholder-transparent shadow-none focus:bg-transparent focus:outline-none focus:ring-0`}
    />
    <label htmlFor={id} className={`pointer-events-none absolute ${icon ? 'left-10' : 'left-4'} top-1/2 z-20 -translate-y-1/2 rounded-lg px-1.5 text-[12px] font-bold text-slate-400 transition-all duration-300 ease-out peer-focus:left-3 peer-focus:top-0 peer-focus:bg-[#141A27] peer-focus:text-[10px] peer-focus:text-[#FECB6E] peer-[:not(:placeholder-shown)]:left-3 peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:bg-[#141A27] peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:text-[#FECB6E]`}>
      {label}
    </label>
    {rightSlot}
  </div>
);

const FloatingSelect: React.FC<FloatingSelectProps> = ({ id, label, value, onChange, accent, icon, children }) => (
  <div className={`relative h-10 rounded-2xl border border-white/12 bg-[#070B14]/90 ${accentMap[accent]} transition-all duration-300`}>
    {icon && <div className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[#FECB6E]">{icon}</div>}
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`h-full w-full rounded-2xl border-0 bg-transparent ${icon ? 'pl-10' : 'pl-4'} pr-4 text-[12px] font-bold text-white outline-none ring-0 focus:bg-transparent focus:outline-none focus:ring-0`}>
      {children}
    </select>
    <label htmlFor={id} className="pointer-events-none absolute left-3 top-0 z-20 -translate-y-1/2 rounded-lg bg-[#141A27] px-1.5 text-[10px] font-black text-[#FECB6E]">
      {label}
    </label>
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
    if (!password) return { label: 'Required', color: 'bg-slate-700', score: 0 };
    if (passwordScore <= 1) return { label: 'Weak', color: 'bg-rose-500', score: 25 };
    if (passwordScore === 2) return { label: 'Medium', color: 'bg-amber-500', score: 50 };
    if (passwordScore === 3) return { label: 'Strong', color: 'bg-cyan-400', score: 75 };
    return { label: 'Enterprise Ready', color: 'bg-emerald-400', score: 100 };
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
        <section className="pp-auth-card mx-auto w-full max-w-[680px] rounded-[1.75rem] p-5 shadow-2xl">
          <div className="mb-4 text-center">
            <Link to="/" className="mx-auto mb-3 inline-flex items-center gap-2 rounded-2xl border border-[#FECB6E]/25 bg-white/[.035] px-3 py-2 text-xs font-black text-[#FECB6E] hover:text-white">PAYPULSE</Link>
            <h1 className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#FFD89B] via-[#FECB6E] to-[#38BDF8]">Create Account</h1>
            <p className="mt-1 text-[11px] font-semibold text-slate-400">Generate your PAY-PULSE User ID and start securely.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="rounded-3xl border border-white/10 bg-white/[.025] p-3.5">
              <div className="mb-3 flex items-center gap-2 text-[11px] font-black uppercase tracking-[.18em] text-[#FECB6E]"><UserRound className="h-4 w-4" /> Personal Information</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><FloatingField id="reg-name" label="Full Name" value={fullName} onChange={setFullName} required autoComplete="name" accent="cyan" icon={<UserRound className="h-4 w-4 text-cyan-300" />} {...focusProps} /></div>
                <div className="sm:col-span-2"><FloatingField id="reg-email" label="Email Address" type="email" value={email} onChange={setEmail} required autoComplete="email" accent="amber" icon={<Mail className="h-4 w-4" />} {...focusProps} /></div>
                <FloatingField id="reg-phone" label="Contact Number" value={contactNo} onChange={setContactNo} autoComplete="tel" accent="violet" icon={<Phone className="h-4 w-4 text-violet-300" />} {...focusProps} />
                <FloatingField id="reg-dob" label="Date of Birth" type="date" value={dob} onChange={setDob} required accent="cyan" icon={<CalendarDays className="h-4 w-4 text-cyan-300" />} {...focusProps} />
                <FloatingSelect id="reg-country" label="Country" value={country} onChange={setCountry} accent="emerald" icon={<Globe2 className="h-4 w-4 text-emerald-300" />}><option>Bangladesh</option><option>United States</option><option>United Kingdom</option><option>Canada</option><option>Australia</option><option>Germany</option><option>France</option><option>Italy</option><option>Spain</option><option>Netherlands</option><option>Belgium</option><option>Sweden</option><option>Norway</option><option>Denmark</option><option>Finland</option><option>Switzerland</option><option>Poland</option><option>Portugal</option><option>Ireland</option><option>Austria</option><option>United Arab Emirates</option><option>Saudi Arabia</option><option>Qatar</option><option>Kuwait</option><option>Oman</option><option>Egypt</option><option>Turkey</option><option>Nigeria</option><option>Kenya</option><option>South Africa</option><option>India</option><option>Pakistan</option><option>Sri Lanka</option><option>Nepal</option><option>Malaysia</option><option>Singapore</option><option>Indonesia</option><option>Thailand</option><option>Philippines</option><option>Vietnam</option><option>Japan</option><option>South Korea</option><option>China</option><option>New Zealand</option><option>Brazil</option><option>Mexico</option><option>Argentina</option><option>Chile</option><option>Colombia</option></FloatingSelect>
                <FloatingSelect id="reg-currency" label="Preferred Currency" value={preferredCurrency} onChange={setPreferredCurrency} accent="rose"><option value="BDT">BDT (Tk)</option><option value="USD">USD ($)</option><option value="EUR">EUR (€)</option><option value="GBP">GBP (£)</option><option value="CAD">CAD (C$)</option><option value="AUD">AUD (A$)</option><option value="INR">INR (₹)</option><option value="AED">AED (د.إ)</option><option value="JPY">JPY (¥)</option><option value="CNY">CNY (CN¥)</option><option value="SAR">SAR (SAR)</option><option value="MYR">MYR (RM)</option><option value="SGD">SGD (S$)</option><option value="THB">THB (฿)</option><option value="BRL">BRL (R$)</option><option value="ZAR">ZAR (R)</option><option value="KRW">KRW (₩)</option><option value="CHF">CHF (CHF)</option><option value="SEK">SEK (kr)</option><option value="NOK">NOK (kr)</option><option value="PKR">PKR (Rs)</option><option value="LKR">LKR (Rs)</option><option value="NGN">NGN (N)</option><option value="KES">KES (KSh)</option><option value="EGP">EGP (E)</option><option value="TRL">TRL (TL)</option><option value="MXN">MXN (MX$)</option><option value="PHP">PHP (P)</option><option value="VND">VND (V)</option><option value="IDR">IDR (Rp)</option><option value="QAR">QAR (QR)</option><option value="KWD">KWD (KD)</option></FloatingSelect>
                <div className="sm:col-span-2"><FloatingField id="reg-address" label="Address Optional" value={address} onChange={setAddress} autoComplete="street-address" accent="emerald" icon={<MapPin className="h-4 w-4 text-emerald-300" />} {...focusProps} /></div>
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-white/[.025] p-3.5">
              <div className="mb-3 flex items-center gap-2 text-[11px] font-black uppercase tracking-[.18em] text-cyan-200"><LockKeyhole className="h-4 w-4" /> Account Credentials</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FloatingField id="reg-password" label="Password" type={showPassword ? 'text' : 'password'} value={password} onChange={setPassword} required autoComplete="new-password" accent="rose" icon={<LockKeyhole className="h-4 w-4 text-rose-300" />} {...focusProps} rightSlot={<button type="button" onClick={() => setShowPassword((prev) => !prev)} className="absolute right-2 top-1/2 z-30 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-xl border border-white/10 bg-white/[.045] text-slate-300 hover:text-white hover:shadow-none">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>} />
                <FloatingField id="reg-confirm-password" label="Confirm Password" type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={setConfirmPassword} required autoComplete="new-password" accent="emerald" icon={<ShieldCheck className="h-4 w-4 text-emerald-300" />} {...focusProps} />
              </div>
              <div className="mt-3 space-y-2"><div className="flex justify-between text-[10px] font-bold"><span className="text-slate-400">Password Strength</span><span className="text-white">{passwordStrength.label}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full transition-all duration-300 ${passwordStrength.color}`} style={{ width: `${passwordStrength.score}%` }} /></div><div className="grid gap-1 sm:grid-cols-2">{ruleResults.map((rule) => <span key={rule.label} className={`flex items-center gap-1.5 text-[10px] font-semibold ${rule.ok ? 'text-emerald-300' : 'text-[#B8B8AC]'}`}><CheckCircle2 className="h-3 w-3" /> {rule.label}</span>)}<span className={`flex items-center gap-1.5 text-[10px] font-semibold ${passwordsMatch ? 'text-emerald-300' : 'text-[#B8B8AC]'}`}><CheckCircle2 className="h-3 w-3" /> {confirmPassword ? (passwordsMatch ? 'Password matched' : 'Password does not match') : 'Confirm password'}</span></div></div>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/10 bg-white/[.025] p-2.5 text-[11px] text-slate-300"><input type="checkbox" checked={agreeTerms} onChange={(e) => setAgreeTerms(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-[#CBA378] accent-[#FECB6E]" /><span>I agree to the <span className="font-bold text-[#FECB6E] underline">PAY-PULSE Terms & Privacy Policy</span>. This creates a normal user account only.</span></label>

            <button type="submit" disabled={isSubmitting || !isFormValid} className="pp-premium-submit pp-shuffle-hover w-full !min-h-[2.6rem] !rounded-2xl !text-[12px]">
              {isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Signing up...</> : <><Sparkles className="h-4 w-4" /> Sign Up</>}
            </button>

            <p className="text-center text-xs font-semibold text-slate-400">Already have an account? <Link to="/login" className="font-black text-[#FECB6E] hover:text-cyan-200">Sign in</Link></p>
          </form>
        </section>
      </div>

      <RegistrationSuccessModal isOpen={modalOpen} userId={generatedUserId} emailSent={emailSentStatus} email={email} onClose={() => { setModalOpen(false); navigate('/login'); }} />
    </div>
  );
};

export default Register;