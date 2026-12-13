import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className = '', id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || (label ? `${generatedId}-${label.toLowerCase().replace(/\s+/g, '-')}` : generatedId);
    return (
      <div className="space-y-1">
        {label && (
          <label htmlFor={inputId} className="block text-[12px] font-semibold text-olive-ink">
            {label}
            {props.required && <span className="ml-0.5 text-olive-danger">*</span>}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? 'true' : undefined}
          className={`h-10 w-full rounded-[8px] border bg-white px-3 text-[14px] text-olive-ink placeholder:text-olive-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:cursor-not-allowed disabled:bg-olive-pale disabled:text-olive-muted ${
            error
              ? 'border-olive-danger focus:border-olive-danger focus:ring-olive-danger/20'
              : 'border-olive-border focus:border-olive-primary focus:ring-olive-light'
          } ${className}`}
          {...props}
        />
        {error ? (
          <p className="text-[12px] font-medium text-olive-danger">{error}</p>
        ) : hint ? (
          <p className="text-[12px] text-olive-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
