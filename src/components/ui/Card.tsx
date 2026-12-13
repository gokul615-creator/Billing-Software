import React from 'react';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ children, className = '', title, subtitle, actions }) => (
  <div className={`rounded-[12px] border border-olive-border bg-white ${className}`}>
    {(title || actions) && (
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-border px-6 py-4 sm:flex-nowrap">
        <div className="min-w-0 flex-1">
          {title && <h3 className="text-[16px] font-semibold text-olive-ink">{title}</h3>}
          {subtitle && <p className="mt-1 text-[12px] text-olive-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </div>
);
