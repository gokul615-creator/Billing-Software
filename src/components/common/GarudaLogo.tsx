import React from 'react';

interface GarudaLogoProps {
  logoDataUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  theme?: 'light' | 'dark';
}

export const GarudaLogo: React.FC<GarudaLogoProps> = ({
  logoDataUrl,
  size = 'md',
  showText = true,
  subtitle = 'Packaging & Supplies',
  theme = 'light',
}) => {
  const boxSize = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-10 w-10';
  const isDark = theme === 'dark';

  return (
    <div className="flex min-w-0 items-center gap-3">
      {logoDataUrl ? (
        <img
          src={logoDataUrl}
          alt="GARUDA PACKS"
          className={`${boxSize} shrink-0 rounded-[8px] border bg-white object-contain p-0.5 ${
            isDark ? 'border-white/20' : 'border-olive-border'
          }`}
        />
      ) : (
        <div
          className={`${boxSize} flex shrink-0 items-center justify-center rounded-[8px] ${
            isDark
              ? 'border border-white/15 bg-olive-primary text-white'
              : 'bg-olive-primary text-white'
          }`}
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 40 40"
            className="h-6 w-6"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M20 6.5L31.5 13V27L20 33.5L8.5 27V13L20 6.5Z"
              stroke="#E9EEDC"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d="M8.5 13L20 19.5L31.5 13"
              stroke="#E9EEDC"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path d="M20 19.5V33.5" stroke="#E9EEDC" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M14 9.8L26 16.4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
      )}
      {showText && (
        <div className="min-w-0">
          <p
            className={`truncate text-[14px] font-bold tracking-wide ${
              isDark ? 'text-white' : 'text-olive-ink'
            }`}
          >
            GARUDA PACKS
          </p>
          {subtitle && (
            <p
              className={`truncate text-[12px] ${
                isDark ? 'text-olive-light/80' : 'text-olive-muted'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
