import React from 'react';

export const LoadingState: React.FC<{
  label?: string;
  className?: string;
}> = ({ label = 'Loading...', className = '' }) => (
  <div
    className={`flex flex-col items-center justify-center gap-3 px-6 py-12 text-center ${className}`}
  >
    <span
      aria-hidden="true"
      className="h-6 w-6 animate-spin rounded-full border-2 border-olive-primary border-t-transparent"
    />
    <p className="text-[14px] font-medium text-olive-muted">{label}</p>
  </div>
);
