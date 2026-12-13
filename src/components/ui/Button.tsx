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
    'bg-olive-primary text-white hover:bg-olive-deep shadow-sm border border-transparent focus:ring-olive-primary',
  secondary:
    'bg-olive-dark text-white hover:bg-olive-ink shadow-sm border border-transparent focus:ring-olive-dark',
  outline:
    'bg-white text-olive-ink hover:bg-olive-pale border border-olive-border shadow-sm focus:ring-olive-primary',
  danger:
    'bg-olive-error text-white hover:opacity-90 shadow-sm border border-transparent focus:ring-olive-error',
  success:
    'bg-olive-success text-white hover:bg-olive-deep shadow-sm border border-transparent focus:ring-olive-success',
  ghost:
    'bg-transparent text-olive-muted hover:bg-olive-pale hover:text-olive-dark border border-transparent focus:ring-olive-secondary',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-[8px]',
  md: 'h-9 px-4 text-sm gap-2 rounded-[10px]',
  lg: 'h-10 px-5 text-sm gap-2 rounded-[10px]',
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
      className={`inline-flex items-center justify-center font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : (
        icon
      )}
      {children}
    </button>
  );
};
