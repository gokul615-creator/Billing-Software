import React from 'react';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ children, className = '', title, subtitle, actions }) => (
  <div className={`rounded-[12px] border border-olive-border bg-white shadow-sm ${className}`}>
    {(title || actions) && (
      <div className="flex items-center justify-between gap-4 border-b border-olive-border px-5 py-3.5">
        <div>
          {title && <h3 className="text-sm font-semibold text-olive-dark">{title}</h3>}
          {subtitle && <p className="mt-0.5 text-xs text-olive-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </div>
);
