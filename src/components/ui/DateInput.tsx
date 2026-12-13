import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatDateDDMMYYYY, parseDDMMYYYYToISO } from '../../lib/api';

interface DateInputProps {
  label?: string;
  value: string; // YYYY-MM-DD or ''
  onChange: (isoDate: string) => void;
  onValidityChange?: (isValid: boolean) => void;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  placeholder?: string;
  ariaLabel?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  className?: string;
}

export const DateInput: React.FC<DateInputProps> = ({
  label,
  value,
  onChange,
  onValidityChange,
  required,
  disabled,
  error,
  placeholder = 'DD/MM/YYYY',
  ariaLabel,
  onKeyDown,
  className = '',
}) => {
  const generatedId = React.useId();
  const hiddenPickerRef = useRef<HTMLInputElement>(null);
  const onValidityRef = useRef(onValidityChange);
  onValidityRef.current = onValidityChange;
  const [text, setText] = useState(() => formatDateDDMMYYYY(value));
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setText(formatDateDDMMYYYY(value));
    setLocalError(null);
    onValidityRef.current?.(true);
  }, [value]);

  const commitText = (rawInput: string = text) => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      if (required && value) {
        setText(formatDateDDMMYYYY(value));
        setLocalError(null);
        onValidityRef.current?.(true);
        return;
      }
      setText('');
      setLocalError(null);
      onValidityRef.current?.(true);
      onChange('');
      return;
    }
    const iso = parseDDMMYYYYToISO(trimmed);
    if (!iso) {
      setLocalError('Invalid date (use DD/MM/YYYY)');
      onValidityRef.current?.(false);
      return;
    }
    setLocalError(null);
    onValidityRef.current?.(true);
    onChange(iso);
  };

  const shownError = error || localError;

  return (
    <div className={`space-y-1 ${className}`}>
      {label && (
        <label htmlFor={generatedId} className="block text-[12px] font-semibold text-olive-ink">
          {label}
          {required && <span className="ml-0.5 text-olive-danger">*</span>}
        </label>
      )}
      <div className="relative">
        <input
          id={generatedId}
          type="text"
          inputMode="numeric"
          aria-label={ariaLabel || label || placeholder}
          aria-invalid={shownError ? 'true' : undefined}
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitText(e.currentTarget.value);
            }
            onKeyDown?.(e);
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            setText(nextText);
            if (localError) {
              const trimmedNext = nextText.trim();
              const becomesValid =
                (!trimmedNext && !required) || Boolean(parseDDMMYYYYToISO(trimmedNext));
              if (becomesValid) {
                setLocalError(null);
                onValidityRef.current?.(true);
              }
            }
          }}
          onBlur={(e) => commitText(e.currentTarget.value)}
          className={`h-10 w-full rounded-[8px] border bg-white pl-3 pr-9 text-[14px] tabular-nums text-olive-ink placeholder:text-olive-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-0 disabled:cursor-not-allowed disabled:bg-olive-pale disabled:text-olive-muted ${
            shownError
              ? 'border-olive-danger focus:border-olive-danger focus:ring-olive-danger/20'
              : 'border-olive-border focus:border-olive-primary focus:ring-olive-light'
          }`}
        />
        <input
          ref={hiddenPickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          disabled={disabled}
          onChange={(e) => {
            const picked = e.target.value;
            setText(formatDateDDMMYYYY(picked));
            setLocalError(null);
            onChange(picked);
          }}
          className="pointer-events-none absolute right-2 top-1/2 h-0 w-0 opacity-0"
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label="Open calendar"
          title="Select date"
          onClick={() => {
            const el = hiddenPickerRef.current;
            if (!el) return;
            if (typeof el.showPicker === 'function') {
              el.showPicker();
            } else {
              el.focus();
              el.click();
            }
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-olive-muted hover:bg-olive-pale hover:text-olive-ink disabled:opacity-50"
        >
          <Calendar strokeWidth={1.75} className="h-[18px] w-[18px]" />
        </button>
      </div>
      {shownError && <p className="text-[12px] font-medium text-olive-danger">{shownError}</p>}
    </div>
  );
};
