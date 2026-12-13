import React from 'react';

export type BadgeTone = 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'olive';

const TONES: Record<BadgeTone, string> = {
  slate: 'bg-olive-pale text-olive-muted border-olive-border',
  green: 'bg-[#E9F2E6] text-olive-success border-[#C8DEC1]',
  amber: 'bg-olive-warningBg text-olive-warning border-[#EED9A4]',
  red: 'bg-[#FBEEEC] text-olive-danger border-[#EFC6C2]',
  blue: 'bg-olive-light text-olive-dark border-[#CFD9BA]',
  olive: 'bg-olive-light text-olive-dark border-[#CFD9BA]',
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'slate', children, className = '' }) => (
  <span
    className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-tight ${TONES[tone]} ${className}`}
  >
    {children}
  </span>
);

export type StatusKind =
  | 'PAID'
  | 'PARTIAL'
  | 'UNPAID'
  | 'DRAFT'
  | 'CANCELLED'
  | 'FINALIZED'
  | 'RECEIVED'
  | 'LOW_STOCK'
  | 'OUT_OF_STOCK'
  | 'IN_STOCK'
  | 'ACTIVE'
  | 'INACTIVE';

const STATUS_META: Record<StatusKind, { label: string; tone: BadgeTone }> = {
  PAID: { label: 'Paid', tone: 'green' },
  PARTIAL: { label: 'Partial', tone: 'amber' },
  UNPAID: { label: 'Unpaid', tone: 'red' },
  DRAFT: { label: 'Draft', tone: 'slate' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
  FINALIZED: { label: 'Finalized', tone: 'green' },
  RECEIVED: { label: 'Received', tone: 'green' },
  LOW_STOCK: { label: 'Low stock', tone: 'amber' },
  OUT_OF_STOCK: { label: 'Out of stock', tone: 'red' },
  IN_STOCK: { label: 'In stock', tone: 'green' },
  ACTIVE: { label: 'Active', tone: 'green' },
  INACTIVE: { label: 'Inactive', tone: 'red' },
};

export const StatusBadge: React.FC<{ status: StatusKind; className?: string }> = ({
  status,
  className,
}) => {
  const meta = STATUS_META[status];
  return (
    <Badge tone={meta.tone} className={className}>
      {meta.label}
    </Badge>
  );
};
