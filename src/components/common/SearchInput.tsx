import React from 'react';
import { Search, X } from 'lucide-react';

interface SearchInputProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  inputRef?: React.Ref<HTMLInputElement>;
  ariaLabel?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  label,
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
  onKeyDown,
  inputRef,
  ariaLabel,
}) => {
  const generatedId = React.useId();
  return (
    <div className={`space-y-1 ${className}`}>
      {label && (
        <label htmlFor={generatedId} className="block text-[12px] font-semibold text-olive-ink">
          {label}
        </label>
      )}
      <div className="relative">
        <Search
          strokeWidth={1.75}
          className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-olive-muted"
        />
        <input
          id={generatedId}
          ref={inputRef}
          type="text"
          data-global-search="true"
          aria-label={ariaLabel || label || placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="h-10 w-full rounded-[8px] border border-olive-border bg-white pl-10 pr-9 text-[14px] text-olive-ink placeholder:text-olive-muted/70 transition-colors focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[8px] p-1 text-olive-muted hover:bg-olive-pale hover:text-olive-ink"
            aria-label="Clear search"
          >
            <X strokeWidth={1.75} className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};
