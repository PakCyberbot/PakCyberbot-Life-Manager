import { type ReactNode, useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import clsx from 'clsx';
import { askConfirm } from '@life-manager/core';

/** Open dialogs, topmost last. Esc and Android's back button only ever act on the top one. */
const openDialogs: { requestClose: () => void }[] = [];

/** For Android's back button. Returns false if no dialog is open. */
export function closeTopDialog(): boolean {
  const top = openDialogs[openDialogs.length - 1];
  top?.requestClose();
  return !!top;
}

/** Lets a detail view inside a page claim Android's back button while it's showing. */
export function useBackButton(onBack: (() => void) | null) {
  const latest = useRef(onBack);
  latest.current = onBack;
  const active = !!onBack;
  useEffect(() => {
    if (!active) return;
    const entry = { requestClose: () => latest.current?.() };
    openDialogs.push(entry);
    return () => void openDialogs.splice(openDialogs.indexOf(entry), 1);
  }, [active]);
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  open,
  onClose,
  title,
  children,
  className,
  savesAsYouGo = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  /** Changes in here are stored immediately, so closing never loses anything. */
  savesAsYouGo?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  /** Something was typed or changed in here, so an accidental click outside mustn't throw it away. */
  const edited = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const requestClose = async () => {
    if (
      edited.current &&
      !savesAsYouGo &&
      !(await askConfirm({
        title: 'Close without saving?',
        message: 'What you typed here will be lost.',
        confirmLabel: 'Close',
        cancelLabel: 'Keep editing',
        danger: true,
      }))
    ) {
      return;
    }
    onCloseRef.current();
  };

  useEffect(() => {
    if (!open) return;
    edited.current = false;
    const entry = { requestClose: () => void requestClose() };
    openDialogs.push(entry);
    const previousFocus = document.activeElement as HTMLElement | null;
    // autoFocus inside the dialog has already run by now; only step in when nothing claimed focus.
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== entry) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        entry.requestClose();
      } else if (e.key === 'Tab' && panelRef.current) {
        const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const [first, last] = [items[0], items[items.length - 1]];
        if (!first) return;
        const inside = panelRef.current.contains(document.activeElement);
        if (e.shiftKey ? document.activeElement === first || !inside : document.activeElement === last || !inside) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      openDialogs.splice(openDialogs.indexOf(entry), 1);
      previousFocus?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => void requestClose()} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onInput={() => (edited.current = true)}
        className={clsx(
          'animate-pop relative z-10 max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl outline-none',
          className
        )}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="min-w-0 text-base font-semibold">
            {title}
          </h2>
          <button
            onClick={() => void requestClose()}
            aria-label="Close"
            className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-background hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
