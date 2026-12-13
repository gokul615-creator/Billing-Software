import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from './Button';

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Unable to load data', message, onRetry }) => (
  <div
    role="alert"
    className="flex flex-col items-center justify-center gap-3 rounded-[12px] border border-[#EFC6C2] bg-[#FBEEEC]/60 px-6 py-8 text-center"
  >
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FBEEEC] text-olive-danger">
      <AlertCircle strokeWidth={1.75} className="h-[18px] w-[18px]" />
    </div>
    <div>
      <h4 className="text-[16px] font-semibold text-olive-ink">{title}</h4>
      <p className="mt-1 max-w-md text-[14px] text-olive-danger">{message}</p>
    </div>
    {onRetry && (
      <Button variant="secondary" size="sm" onClick={onRetry}>
        Try Again
      </Button>
    )}
  </div>
);
