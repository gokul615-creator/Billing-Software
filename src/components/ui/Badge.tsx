import React from 'react';

export type BadgeTone = 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'olive';

const TONES: Record<BadgeTone, string> = {
  slate: 'bg-[#F3F4EF] text-olive-muted border-olive-border',
  green: 'bg-[#E9F2E6] text-olive-success border-[#C6DEC0]',
  amber: 'bg-[#FCF5E8] text-[#9E6E1C] border-[#F0D9AA]',
  red: 'bg-[#FBEEEC] text-olive-error border-[#EFC6C2]',
  blue: 'bg-olive-light text-olive-deep border-[#CFD9BA]',
  olive: 'bg-olive-light text-olive-dark border-[#CFD9BA]',
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'slate', children, className = '' }) => (
  <span
    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight ${TONES[tone]} ${className}`}
  >
    {children}
  </span>
);
