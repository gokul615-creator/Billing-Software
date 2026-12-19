import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  type: ToastType;
  title: string;
  message?: string;
}

interface ToastContextValue {
  notify: (type: ToastType, title: string, message?: string) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let nextId = 1;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastType, title: string, message?: string) => {
      const id = nextId++;
      setToasts((prev) => [...prev, { id, type, title, message }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      notify,
      success: (title, msg) => notify('success', title, msg),
      error: (title, msg) => notify('error', title, msg),
      info: (title, msg) => notify('info', title, msg),
    }),
    [notify],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-96 max-w-[calc(100vw-2rem)] flex-col-reverse gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-[12px] border bg-white p-4 shadow-lg transition-all duration-150 ${
              t.type === 'error'
                ? 'border-[#EFC6C2]'
                : t.type === 'success'
                  ? 'border-[#C8DEC1]'
                  : 'border-olive-border'
            }`}
          >
            {t.type === 'success' && (
              <CheckCircle2
                strokeWidth={1.75}
                className="mt-0.5 h-[18px] w-[18px] shrink-0 text-olive-success"
              />
            )}
            {t.type === 'error' && (
              <AlertCircle
                strokeWidth={1.75}
                className="mt-0.5 h-[18px] w-[18px] shrink-0 text-olive-danger"
              />
            )}
            {t.type === 'info' && (
              <Info
                strokeWidth={1.75}
                className="mt-0.5 h-[18px] w-[18px] shrink-0 text-olive-primary"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold text-olive-ink">{t.title}</p>
              {t.message && <p className="mt-0.5 text-[12px] text-olive-muted">{t.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded-[8px] p-1 text-olive-muted hover:bg-olive-pale hover:text-olive-ink"
            >
              <X strokeWidth={1.75} className="h-[18px] w-[18px]" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
