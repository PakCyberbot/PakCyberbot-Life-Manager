import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Info, Trash2, X } from 'lucide-react';
import { useFeedbackStore, useTrashStore, type ToastItem } from '@life-manager/core';

export function Toaster() {
  const toasts = useFeedbackStore((s) => s.toasts);
  return (
    // Sits above the mobile tab bar; on desktop that just reads as a little breathing room.
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-5"
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}

function Toast({ toast }: { toast: ToastItem }) {
  const dismiss = useFeedbackStore((s) => s.dismissToast);
  const restore = useTrashStore((s) => s.restore);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const start = () => (timer.current = setTimeout(() => dismiss(toast.id), toast.durationMs));
  const stop = () => clearTimeout(timer.current);
  useEffect(() => {
    start();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const act = async () => {
    dismiss(toast.id);
    toast.onAction?.();
    if (toast.undo) {
      await restore(toast.undo.table, toast.undo.id);
      await toast.undo.afterRestore?.();
    }
  };
  const actionLabel = toast.undo ? 'Undo' : toast.actionLabel;

  return (
    <div
      onPointerEnter={stop}
      onPointerLeave={start}
      className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-xl"
    >
      {toast.undo ? (
        <Trash2 size={16} className="mt-0.5 shrink-0 text-muted" />
      ) : toast.tone === 'error' ? (
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" />
      ) : toast.tone === 'success' ? (
        <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" />
      ) : (
        <Info size={16} className="mt-0.5 shrink-0 text-primary" />
      )}
      <p className="min-w-0 flex-1 break-words">{toast.message}</p>
      {actionLabel && (
        <button onClick={() => void act()} className="shrink-0 font-semibold text-primary hover:underline">
          {actionLabel}
        </button>
      )}
      <button onClick={() => dismiss(toast.id)} aria-label="Dismiss" className="mt-0.5 shrink-0 text-muted hover:text-foreground">
        <X size={14} />
      </button>
    </div>
  );
}
