import React from 'react';

interface GarudaLogoProps {
  logoDataUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
}

export const GarudaLogo: React.FC<GarudaLogoProps> = ({
  logoDataUrl,
  size = 'md',
  showText = true,
  subtitle = 'Packaging & Supplies',
}) => {
  const boxSize = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-9 w-9';

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      {logoDataUrl ? (
        <img
          src={logoDataUrl}
          alt="GARUDA PACKS"
          className={`${boxSize} shrink-0 rounded-[10px] border border-olive-border bg-white object-contain p-0.5`}
        />
      ) : (
        <div
          className={`${boxSize} shrink-0 flex items-center justify-center rounded-[10px] bg-olive-primary text-white shadow-sm`}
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
          <p className="truncate text-sm font-bold tracking-wide text-olive-dark">GARUDA PACKS</p>
          {subtitle && <p className="truncate text-[11px] text-olive-muted">{subtitle}</p>}
        </div>
      )}
    </div>
  );
};
