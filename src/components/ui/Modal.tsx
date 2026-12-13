import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
  footer,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#283226]/45 p-4 backdrop-blur-[1px]">
      <div
        className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[12px] border border-olive-border bg-white shadow-2xl ${maxWidthClass}`}
      >
        <div className="flex items-start justify-between border-b border-olive-border bg-olive-pale/60 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-olive-dark">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-olive-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[8px] p-1.5 text-olive-muted hover:bg-olive-light hover:text-olive-dark"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-olive-border bg-olive-bg px-6 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
