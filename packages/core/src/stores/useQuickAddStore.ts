import { create } from 'zustand';
import type { QuickKind } from '@life-manager/shared';

interface QuickAddState {
  open: boolean;
  text: string;
  /** null lets the text decide. */
  kind: QuickKind | null;
  openQuickAdd: (initial?: { text?: string; kind?: QuickKind }) => void;
  close: () => void;
}

/** The one "+" form, openable from anywhere: a button, a shortcut, search, a widget. */
export const useQuickAddStore = create<QuickAddState>((set) => ({
  open: false,
  text: '',
  kind: null,
  openQuickAdd: (initial) => set({ open: true, text: initial?.text ?? '', kind: initial?.kind ?? null }),
  close: () => set({ open: false }),
}));
