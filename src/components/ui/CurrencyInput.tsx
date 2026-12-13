import React from 'react';
import { paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';

interface CurrencyInputProps {
  label?: string;
  valuePaise: number;
  onChangePaise: (paise: number) => void;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

export const CurrencyInput: React.FC<CurrencyInputProps> = ({
  label,
  valuePaise,
  onChangePaise,
  error,
  required,
  disabled,
  placeholder = '0.00',
  className = '',
}) => {
  const generatedId = React.useId();
  const [text, setText] = React.useState(() =>
    valuePaise === 0 ? '' : paiseToDecimalString(valuePaise),
  );
  const [focused, setFocused] = React.useState(false);

  React.useEffect(() => {
    if (!focused) {
      setText(valuePaise === 0 ? '' : paiseToDecimalString(valuePaise));
    }
  }, [valuePaise, focused]);

  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={generatedId} className="block text-[12px] font-semibold text-olive-ink">
          {label}
          {required && <span className="ml-0.5 text-olive-danger">*</span>}
        </label>
      )}
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-olive-muted"
        >
          ₹
        </span>
        <input
          id={generatedId}
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            const p = rupeesToPaise(text);
            onChangePaise(p);
            setText(p === 0 ? '' : paiseToDecimalString(p));
          }}
          onChange={(e) => {
            const raw = e.target.value;
            if (/^\d*(\.\d{0,2})?$/.test(raw)) {
              setText(raw);
              onChangePaise(rupeesToPaise(raw));
            }
          }}
          className={`h-10 w-full rounded-[8px] border bg-white pl-7 pr-3 text-right text-[14px] tabular-nums text-olive-ink placeholder:text-olive-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:cursor-not-allowed disabled:bg-olive-pale disabled:text-olive-muted ${
            error
              ? 'border-olive-danger focus:border-olive-danger focus:ring-olive-danger/20'
              : 'border-olive-border focus:border-olive-primary focus:ring-olive-light'
          } ${className}`}
        />
      </div>
      {error && <p className="text-[12px] font-medium text-olive-danger">{error}</p>}
    </div>
  );
};
