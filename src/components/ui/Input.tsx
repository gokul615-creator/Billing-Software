import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className = '', id, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
    return (
      <div className="space-y-1">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-medium text-olive-ink">
            {label}
            {props.required && <span className="ml-0.5 text-olive-error">*</span>}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-olive-ink placeholder:text-olive-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:bg-olive-pale disabled:text-olive-muted ${
            error
              ? 'border-olive-error focus:border-olive-error focus:ring-olive-error/20'
              : 'border-olive-border focus:border-olive-primary focus:ring-olive-light'
          } ${className}`}
          {...props}
        />
        {error ? (
          <p className="text-xs text-olive-error">{error}</p>
        ) : hint ? (
          <p className="text-xs text-olive-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
