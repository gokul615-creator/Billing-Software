import React from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, actions }) => (
  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-border pb-4">
    <div className="min-w-0">
      <h1 className="text-[24px] font-bold leading-tight tracking-[-0.01em] text-olive-ink">
        {title}
      </h1>
      {subtitle && <p className="mt-1 text-[14px] text-olive-muted">{subtitle}</p>}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
