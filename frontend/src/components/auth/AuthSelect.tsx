import React from 'react';

/** Native select whose label floats on focus or after a selection. */
export type AuthSelectProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
};

export const AuthSelect: React.FC<AuthSelectProps> = ({ id, label, value, onChange, icon, children }) => (
  <div className={`ppa-select-wrap${icon ? ' has-icon' : ''}`}>
    {icon && (
      <span className="ppa-field__icon" aria-hidden="true">
        {icon}
      </span>
    )}
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="ppa-select"
      required
    >
      <option value="" disabled hidden></option>
      {children}
    </select>
    <label htmlFor={id} className="ppa-field__label">
      {label}
    </label>
    <svg
      className="ppa-select-wrap__chevron"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  </div>
);

export default AuthSelect;
