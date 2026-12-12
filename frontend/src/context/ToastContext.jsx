import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

const ToastContext = createContext(null);

function normalizeToastArgs(message, optionsOrDuration, defaultDuration) {
  if (typeof optionsOrDuration === 'number') {
    return { message, duration: optionsOrDuration };
  }
  const opts = optionsOrDuration && typeof optionsOrDuration === 'object' ? optionsOrDuration : {};
  return {
    message,
    duration: opts.duration ?? defaultDuration,
    actionLabel: opts.actionLabel || '',
    actionTo: opts.actionTo || '',
  };
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    ({ type = 'info', message, duration = 2800, actionLabel = '', actionTo = '' }) => {
      if (!message) {
        return null;
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-1), { id, type, message, actionLabel, actionTo }]);
      if (duration > 0) {
        setTimeout(() => removeToast(id), duration);
      }
      return id;
    },
    [removeToast]
  );

  const api = useMemo(
    () => ({
      addToast,
      removeToast,
      success: (message, optionsOrDuration) =>
        addToast({ type: 'success', ...normalizeToastArgs(message, optionsOrDuration, 2800) }),
      error: (message, optionsOrDuration) =>
        addToast({ type: 'error', ...normalizeToastArgs(message, optionsOrDuration, 5000) }),
      warning: (message, optionsOrDuration) =>
        addToast({ type: 'warning', ...normalizeToastArgs(message, optionsOrDuration, 3500) }),
      info: (message, optionsOrDuration) =>
        addToast({ type: 'info', ...normalizeToastArgs(message, optionsOrDuration, 2800) }),
    }),
    [addToast, removeToast]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-label="Notifications"
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed left-1/2 top-3 z-[70] flex w-auto max-w-md -translate-x-1/2 flex-col items-center gap-2 px-4 sm:px-0"
      >
        {toasts.map((toast) => {
          const styleMap = {
            success:
              'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/95 dark:text-emerald-100',
            error:
              'border-red-300 bg-red-50 text-red-900 dark:border-red-700 dark:bg-red-950/95 dark:text-red-100',
            warning:
              'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/95 dark:text-amber-100',
            info:
              'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
          };
          return (
            <div
              key={toast.id}
              role={toast.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex w-full items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur-md transition ${
                styleMap[toast.type] || styleMap.info
              }`}
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
                <span>{toast.message}</span>
                {toast.actionTo && toast.actionLabel && (
                  <Link
                    to={toast.actionTo}
                    onClick={() => removeToast(toast.id)}
                    className="font-semibold underline underline-offset-2 hover:opacity-80"
                  >
                    {toast.actionLabel}
                  </Link>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
