import { create } from 'zustand';
import { newId } from '@life-manager/shared';
import { logError } from '../errorLog';

// Everything either app says to the user outside a screen: short messages at the bottom, "Deleted ·
// Undo", and yes/no questions. Imports no other store, so every store can use it.

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Set for "Deleted": which row Undo brings back, and anything else needed to put it back fully. */
  undo?: { table: string; id: string; afterRestore?: () => Promise<void> };
  durationMs: number;
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface FeedbackState {
  toasts: ToastItem[];
  confirmRequest: (ConfirmRequest & { answer: (yes: boolean) => void }) | null;
  dismissToast: (id: string) => void;
  /** Changes each time something is worth celebrating. */
  celebration: string | null;
}

const MAX_TOASTS = 3;

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  toasts: [],
  confirmRequest: null,
  celebration: null,
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export function showToast(message: string, options: Partial<Omit<ToastItem, 'id' | 'message'>> = {}) {
  const toast: ToastItem = { id: newId(), message, tone: 'info', durationMs: 6000, ...options };
  if (toast.tone === 'error') logError('message', message);
  useFeedbackStore.setState((s) => ({ toasts: [...s.toasts, toast].slice(-MAX_TOASTS) }));
}

export function celebrate(message: string) {
  useFeedbackStore.setState({ celebration: newId() });
  showToast(message, { tone: 'success' });
}

/** Call after moving a row to Trash. */
export function announceDeleted(table: string, id: string, label: string, afterRestore?: () => Promise<void>) {
  const name = label.length > 40 ? `${label.slice(0, 40)}…` : label;
  showToast(`Deleted “${name}”`, { undo: { table, id, afterRestore }, durationMs: 8000 });
}

/** Asks a yes/no question in the app's own dialog. */
export function askConfirm(request: ConfirmRequest): Promise<boolean> {
  useFeedbackStore.getState().confirmRequest?.answer(false); // never leave an earlier question hanging
  return new Promise((resolve) => {
    useFeedbackStore.setState({
      confirmRequest: {
        ...request,
        answer: (yes) => {
          useFeedbackStore.setState({ confirmRequest: null });
          resolve(yes);
        },
      },
    });
  });
}
