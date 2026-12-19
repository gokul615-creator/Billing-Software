import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

interface SortableHeaderProps {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  align?: 'left' | 'right';
  className?: string;
}

export const SortableHeader: React.FC<SortableHeaderProps> = ({
  label,
  active,
  direction,
  onClick,
  align = 'left',
  className = '',
}) => (
  <th className={className} aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
    <button
      type="button"
      onClick={onClick}
      className={`group inline-flex w-full items-center gap-1 rounded-[4px] font-semibold uppercase tracking-wide transition-colors duration-150 hover:text-olive-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-olive-primary ${
        align === 'right' ? 'justify-end' : 'justify-start'
      } ${active ? 'text-olive-ink' : 'text-olive-muted'}`}
    >
      <span>{label}</span>
      {active ? (
        direction === 'asc' ? (
          <ArrowUp strokeWidth={2} className="h-3.5 w-3.5 shrink-0 text-olive-primary" />
        ) : (
          <ArrowDown strokeWidth={2} className="h-3.5 w-3.5 shrink-0 text-olive-primary" />
        )
      ) : (
        <ArrowUpDown
          strokeWidth={1.75}
          className="h-3.5 w-3.5 shrink-0 opacity-40 transition-opacity duration-150 group-hover:opacity-80"
        />
      )}
    </button>
  </th>
);
