import React from 'react';

export const LoadingState: React.FC<{
  label?: string;
  variant?: 'spinner' | 'table';
  rows?: number;
  className?: string;
}> = ({ label = 'Loading...', variant = 'table', rows = 4, className = '' }) => {
  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-label={label}
        className={`space-y-3 px-4 py-5 ${className}`}
      >
        <div className="h-9 w-full animate-pulse rounded-[8px] bg-olive-pale" />
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="grid grid-cols-12 items-center gap-3">
            <div className="col-span-4 h-7 animate-pulse rounded-[6px] bg-olive-pale/80" />
            <div className="col-span-2 h-7 animate-pulse rounded-[6px] bg-olive-pale/60" />
            <div className="col-span-3 h-7 animate-pulse rounded-[6px] bg-olive-pale/80" />
            <div className="col-span-3 h-7 animate-pulse rounded-[6px] bg-olive-pale/60" />
          </div>
        ))}
        <p className="pt-1 text-center text-[12px] font-medium text-olive-muted">{label}</p>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`flex flex-col items-center justify-center gap-3 px-6 py-12 text-center ${className}`}
    >
      <span
        aria-hidden="true"
        className="h-6 w-6 animate-spin rounded-full border-2 border-olive-primary border-t-transparent"
      />
      <p className="text-[14px] font-medium text-olive-muted">{label}</p>
    </div>
  );
};
