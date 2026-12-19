import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  hasUnsavedChanges?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  hasUnsavedChanges = false,
  children,
  footer,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const unsavedRef = useRef(hasUnsavedChanges);
  unsavedRef.current = hasUnsavedChanges;
  const [discardPromptOpen, setDiscardPromptOpen] = useState(false);
  const discardOpenRef = useRef(discardPromptOpen);
  discardOpenRef.current = discardPromptOpen;
  const titleId = React.useId();

  useEffect(() => {
    if (!open) {
      setDiscardPromptOpen(false);
    }
  }, [open]);

  const requestClose = () => {
    if (unsavedRef.current && !discardOpenRef.current) {
      setDiscardPromptOpen(true);
      return;
    }
    setDiscardPromptOpen(false);
    onCloseRef.current();
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    // Focus first interactive element inside modal body strictly once when dialog opens
    const focusTimer = window.setTimeout(() => {
      const root = dialogRef.current;
      if (!root || root.getClientRects().length === 0) return;
      if (!root.contains(document.activeElement)) {
        const autofocusTarget = root.querySelector<HTMLElement>('[autofocus]');
        const firstBodyFocusable = bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        const firstFocusable =
          autofocusTarget || firstBodyFocusable || root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        firstFocusable?.focus();
      }
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      const root = dialogRef.current;
      if (!root || root.getClientRects().length === 0) {
        return;
      }

      // Only handle keyboard navigation for the topmost visible dialog
      const visibleDialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(
        (d) => d.getClientRects().length > 0,
      );
      if (visibleDialogs[visibleDialogs.length - 1] !== root.parentElement) {
        return;
      }

      if (e.key === 'Escape') {
        e.stopPropagation();
        if (discardOpenRef.current) {
          setDiscardPromptOpen(false);
          return;
        }
        requestCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const focusables = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null,
        );

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first || !root.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !root.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (
        previouslyFocused &&
        previouslyFocused.isConnected &&
        typeof previouslyFocused.focus === 'function'
      ) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="modal-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#283226]/45 p-4 backdrop-blur-[1px]"
    >
      <div
        ref={dialogRef}
        className={`modal-panel-enter flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[12px] border border-olive-border bg-white shadow-xl ${maxWidthClass}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-olive-border bg-olive-pale px-6 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[16px] font-semibold text-olive-ink">
              {title}
            </h2>
            {subtitle && <p className="mt-1 text-[12px] text-olive-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="rounded-[8px] p-1.5 text-olive-muted transition-colors duration-150 hover:bg-olive-light hover:text-olive-ink"
            aria-label="Close dialog"
          >
            <X strokeWidth={1.75} className="h-[18px] w-[18px]" />
          </button>
        </div>

        {discardPromptOpen && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EED9A4] bg-olive-warningBg px-6 py-3"
          >
            <div className="flex items-center gap-2 text-[13px] font-medium text-olive-warning">
              <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0" />
              <span>You have unsaved changes. Discard them and close?</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDiscardPromptOpen(false)}
                className="h-8 rounded-[8px] border border-olive-border bg-white px-3 text-[12px] font-semibold text-olive-ink transition-colors duration-150 hover:bg-olive-pale"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiscardPromptOpen(false);
                  onCloseRef.current();
                }}
                className="h-8 rounded-[8px] bg-olive-danger px-3 text-[12px] font-semibold text-white transition-colors duration-150 hover:bg-[#8E3228]"
              >
                Discard &amp; Close
              </button>
            </div>
          </div>
        )}

        <div ref={bodyRef} className="flex-1 overflow-y-auto px-6 py-6">
          {children}
        </div>

        {footer && (
          <div className="flex items-center justify-end gap-3 border-t border-olive-border bg-olive-bg px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
