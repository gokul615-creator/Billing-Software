import React from 'react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, hint, className = '', id, children, ...props }, ref) => {
    const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
    return (
      <div className="space-y-1">
        {label && (
          <label htmlFor={selectId} className="block text-xs font-medium text-olive-ink">
            {label}
            {props.required && <span className="ml-0.5 text-olive-error">*</span>}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={`w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-olive-ink transition-colors focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:bg-olive-pale disabled:text-olive-muted ${
            error
              ? 'border-olive-error focus:border-olive-error focus:ring-olive-error/20'
              : 'border-olive-border focus:border-olive-primary focus:ring-olive-light'
          } ${className}`}
          {...props}
        >
          {children}
        </select>
        {error ? (
          <p className="text-xs text-olive-error">{error}</p>
        ) : hint ? (
          <p className="text-xs text-olive-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Select.displayName = 'Select';
