import React, { useEffect } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

const VARIANT_STYLES: Record<ToastVariant, string> = {
  success: 'border-sage-200 bg-sage-50 text-sage-800',
  info: 'border-line bg-card text-ink-900',
  warning: 'border-amber-400/50 bg-amber-100 text-amber-800',
  error: 'border-danger-200 bg-danger-50 text-danger-700',
};

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  useEffect(() => {
    if (!toast) return;
    const ms = toast.durationMs ?? 4500;
    if (ms <= 0) return;
    const timer = window.setTimeout(onDismiss, ms);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const icon =
    toast.variant === 'success' ? (
      <CheckCircle2 className="w-4 h-4 shrink-0 text-sage-700" />
    ) : toast.variant === 'warning' ? (
      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-800" />
    ) : toast.variant === 'error' ? (
      <AlertCircle className="w-4 h-4 shrink-0 text-danger-700" />
    ) : (
      <Info className="w-4 h-4 shrink-0 text-ink-600" />
    );

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 shadow-lg flex items-start gap-3 text-xs ${VARIANT_STYLES[toast.variant]}`}
    >
      <div className="mt-0.5">{icon}</div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold">{toast.title}</div>
        {toast.description && (
          <div className="mt-0.5 text-[11px] opacity-90">{toast.description}</div>
        )}
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.();
              onDismiss();
            }}
            className="mt-1.5 inline-flex items-center font-semibold underline underline-offset-2 hover:opacity-80"
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="p-0.5 rounded opacity-70 hover:opacity-100"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
