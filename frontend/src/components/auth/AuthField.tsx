import React from 'react';

/**
 * Floating-label text/password input used across the auth module.
 * The placeholder must stay a single space — the label floats with
 * `:focus` / `:not(:placeholder-shown)`, so no JS layout tracking is needed.
 */
export type AuthFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  icon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  mono?: boolean;
  inputMode?: 'text' | 'email' | 'numeric' | 'tel' | 'search';
  maxLength?: number;
  onFocus?: () => void;
  onBlur?: () => void;
};

export const AuthField: React.FC<AuthFieldProps> = ({
  id,
  label,
  value,
  onChange,
  type = 'text',
  required,
  autoComplete,
  icon,
  rightSlot,
  mono,
  inputMode,
  maxLength,
  onFocus,
  onBlur,
}) => (
  <div className="ppa-field">
    {icon && (
      <span className="ppa-field__icon" aria-hidden="true">
        {icon}
      </span>
    )}
    <input
      id={id}
      type={type}
      value={value}
      required={required}
      autoComplete={autoComplete}
      inputMode={inputMode}
      maxLength={maxLength}
      placeholder=" "
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={(e) => onChange(e.target.value)}
      className={[
        'ppa-field__input',
        icon ? 'has-icon' : '',
        rightSlot ? 'has-slot' : '',
        mono ? 'mono' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    />
    <label htmlFor={id} className="ppa-field__label">
      {label}
    </label>
    {rightSlot && <span className="ppa-field__slot">{rightSlot}</span>}
  </div>
);

export default AuthField;
