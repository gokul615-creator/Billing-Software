import React from 'react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, hint, className = '', id, children, ...props }, ref) => {
    const generatedId = React.useId();
    const selectId = id || (label ? `${generatedId}-${label.toLowerCase().replace(/\s+/g, '-')}` : generatedId);
    return (
      <div className="space-y-1">
        {label && (
          <label htmlFor={selectId} className="block text-[12px] font-semibold text-olive-ink">
            {label}
            {props.required && <span className="ml-0.5 text-olive-danger">*</span>}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? 'true' : undefined}
          className={`h-10 w-full rounded-[8px] border bg-white px-3 text-[14px] text-olive-ink transition-colors focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:cursor-not-allowed disabled:bg-olive-pale disabled:text-olive-muted ${
            error
              ? 'border-olive-danger focus:border-olive-danger focus:ring-olive-danger/20'
              : 'border-olive-border focus:border-olive-primary focus:ring-olive-light'
          } ${className}`}
          {...props}
        >
          {children}
        </select>
        {error ? (
          <p className="text-[12px] font-medium text-olive-danger">{error}</p>
        ) : hint ? (
          <p className="text-[12px] text-olive-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Select.displayName = 'Select';
