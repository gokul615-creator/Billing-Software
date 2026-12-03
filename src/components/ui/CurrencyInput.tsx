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
  const [text, setText] = React.useState(() => (valuePaise === 0 ? '' : paiseToDecimalString(valuePaise)));
  const [focused, setFocused] = React.useState(false);

  React.useEffect(() => {
    if (!focused) {
      setText(valuePaise === 0 ? '' : paiseToDecimalString(valuePaise));
    }
  }, [valuePaise, focused]);

  return (
    <div className="space-y-1">
      {label && (
        <label className="block text-xs font-medium text-slate-700">
          {label}
          {required && <span className="ml-0.5 text-rose-500">*</span>}
        </label>
      )}
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
          ₹
        </span>
        <input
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
            if (/^-?\d*(\.\d{0,2})?$/.test(raw) || raw === '') {
              setText(raw);
              onChangePaise(rupeesToPaise(raw));
            }
          }}
          className={`w-full rounded-lg border bg-white py-2 pl-7 pr-3 text-right text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:bg-slate-100 disabled:text-slate-500 ${
            error
              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
              : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100'
          } ${className}`}
        />
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
};
