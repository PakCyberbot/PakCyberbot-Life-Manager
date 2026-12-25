import { create } from 'zustand';
import type { QuickKind } from '@life-manager/shared';

interface QuickAddState {
  open: boolean;
  text: string;
  /** null lets the text decide. */
  kind: QuickKind | null;
  /** Runs once the item is saved, not when the form is cancelled. */
  onSaved: (() => void) | null;
  openQuickAdd: (initial?: { text?: string; kind?: QuickKind; onSaved?: () => void }) => void;
  close: () => void;
  /** The question in "Ask your life", or null while it's closed. */
  asking: string | null;
  openAsk: (question?: string) => void;
  closeAsk: () => void;
}

/** The one "+" form, openable from anywhere: a button, a shortcut, search, a widget. */
export const useQuickAddStore = create<QuickAddState>((set) => ({
  open: false,
  text: '',
  kind: null,
  onSaved: null,
  openQuickAdd: (initial) => set({ open: true, text: initial?.text ?? '', kind: initial?.kind ?? null, onSaved: initial?.onSaved ?? null }),
  close: () => set({ open: false }),
  asking: null,
  openAsk: (question = '') => set({ asking: question }),
  closeAsk: () => set({ asking: null }),
}));
