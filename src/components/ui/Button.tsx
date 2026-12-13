import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-olive-primary text-white hover:bg-olive-deep active:bg-olive-dark border border-transparent focus-visible:ring-olive-primary',
  secondary:
    'bg-white text-olive-ink hover:bg-olive-pale active:bg-olive-light border border-olive-border focus-visible:ring-olive-primary',
  outline:
    'bg-white text-olive-ink hover:bg-olive-pale active:bg-olive-light border border-olive-border focus-visible:ring-olive-primary',
  danger:
    'bg-olive-danger text-white hover:bg-[#8E3228] active:bg-[#7A2A21] border border-transparent focus-visible:ring-olive-danger',
  success:
    'bg-olive-success text-white hover:bg-olive-deep active:bg-olive-dark border border-transparent focus-visible:ring-olive-success',
  ghost:
    'bg-transparent text-olive-muted hover:bg-olive-pale hover:text-olive-ink active:bg-olive-light border border-transparent focus-visible:ring-olive-primary',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-[13px] gap-1.5 rounded-[8px]',
  md: 'h-10 px-4 text-[14px] gap-2 rounded-[8px]',
  lg: 'h-10 px-5 text-[14px] gap-2 rounded-[8px]',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}) => {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex shrink-0 items-center justify-center font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
      {children}
    </button>
  );
};
