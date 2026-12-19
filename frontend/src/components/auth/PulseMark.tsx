import React from 'react';

/**
 * PAY-PULSE brand mark — a pulse waveform inside a glossy rounded square.
 * Used across the auth module (panels, headers, modals, favicon).
 */
export const PulseMark: React.FC<{ size?: number; className?: string }> = ({ size = 20, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M2 12h4l2.5-7 4.5 14 3-9 1.8 4H22" />
  </svg>
);

export default PulseMark;
