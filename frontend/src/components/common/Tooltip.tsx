import React, { useState } from 'react';

export const Tooltip: React.FC<{ content: React.ReactNode; children: React.ReactElement; side?: 'top' | 'bottom' | 'left' | 'right' }> = ({ content, children, side = 'top' }) => {
  const [open, setOpen] = useState(false);
  const pos = side === 'bottom' ? 'left-1/2 top-full mt-2 -translate-x-1/2' : side === 'left' ? 'right-full top-1/2 mr-2 -translate-y-1/2' : side === 'right' ? 'left-full top-1/2 ml-2 -translate-y-1/2' : 'bottom-full left-1/2 mb-2 -translate-x-1/2';
  return <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>{children}{open && <span className={`tooltip-card pointer-events-none absolute z-[160] whitespace-nowrap ${pos}`}>{content}</span>}</span>;
};

export default Tooltip;
