import { create } from 'zustand';

// Tiny cross-screen signals: "when <screen> next mounts/updates, jump to this item." Used by a
// Task's linked book/video (→ Library) and by Mind Maps' reference cards (→ a goal's detail, a
// calendar event, a Library item). Each consuming screen acts on its signal once and clears it,
// so it only fires once per navigation.

export interface LibraryFocusTarget {
  type: 'book' | 'video' | 'webLink';
  id: string;
}

interface UiFocusState {
  libraryFocus: LibraryFocusTarget | null;
  setLibraryFocus: (target: LibraryFocusTarget) => void;
  clearLibraryFocus: () => void;
  /** A goal id — Goals opens that goal's detail view. */
  goalFocus: string | null;
  setGoalFocus: (goalId: string) => void;
  clearGoalFocus: () => void;
  /** A calendar event id — Calendar jumps to its month and opens it. */
  eventFocus: string | null;
  setEventFocus: (eventId: string) => void;
  clearEventFocus: () => void;
  /** A mind map id — Mind Maps opens it. */
  mindMapFocus: string | null;
  setMindMapFocus: (mapId: string | null) => void;
  /** A note id: Notes opens it. */
  noteFocus: string | null;
  setNoteFocus: (noteId: string | null) => void;
}

export const useUiFocusStore = create<UiFocusState>((set) => ({
  libraryFocus: null,
  setLibraryFocus: (target) => set({ libraryFocus: target }),
  clearLibraryFocus: () => set({ libraryFocus: null }),
  goalFocus: null,
  setGoalFocus: (goalId) => set({ goalFocus: goalId }),
  clearGoalFocus: () => set({ goalFocus: null }),
  eventFocus: null,
  setEventFocus: (eventId) => set({ eventFocus: eventId }),
  clearEventFocus: () => set({ eventFocus: null }),
  mindMapFocus: null,
  setMindMapFocus: (mapId) => set({ mindMapFocus: mapId }),
  noteFocus: null,
  setNoteFocus: (noteId) => set({ noteFocus: noteId }),
}));
