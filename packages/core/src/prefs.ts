// Layout choices the user makes, stored as one JSON setting each so they follow them to every device.
// Read with useSettingsStore((s) => s.prefs.x), write with setPref('x', value).

import type { ReminderKind } from '@life-manager/shared';

export interface CardLayout {
  /** Card ids in the user's order; ones missing here go last. */
  order: string[];
  hidden: string[];
  /** Overrides a card's own default width. */
  wide: Record<string, boolean>;
}

export type ReminderSwitches = Record<ReminderKind, boolean>;

export interface Prefs {
  sidebar: { order: string[]; groupOf: Record<string, string>; pinned: string[] };
  dashboard: CardLayout;
  /** The phone's dashboard is arranged separately: what fits there is different. */
  dashboardMobile: CardLayout;
  /** Phone bottom bar, between Dashboard and More. */
  mobileTabs: string[];
  privacyMode: boolean;
  /** Kinds of dated things the calendar leaves out. */
  calendarHidden: string[];
  /** Which reminders each kind of device shows; chosen separately so one doesn't repeat the other. */
  remindersDesktop: ReminderSwitches;
  remindersMobile: ReminderSwitches;
  /** The hour that once-a-day reminders come. */
  reminderHour: number;
  /** Books to finish this year; 0 means no goal. */
  yearlyBooks: number;
  /** The welcome setup was finished or skipped. */
  welcomed: boolean;
}

const emptyLayout: CardLayout = { order: [], hidden: [], wide: {} };

export const DEFAULT_PREFS: Prefs = {
  sidebar: { order: [], groupOf: {}, pinned: [] },
  dashboard: emptyLayout,
  dashboardMobile: emptyLayout,
  mobileTabs: ['goals', 'calendar', 'library'],
  privacyMode: false,
  calendarHidden: [],
  remindersDesktop: { events: true, slots: true, tasks: true, appointments: true, birthdays: true, money: true, people: true },
  // Android has to ask for permission first, so on the phone they start off.
  remindersMobile: { events: false, slots: false, tasks: false, appointments: false, birthdays: false, money: false, people: false },
  reminderHour: 9,
  yearlyBooks: 0,
  welcomed: false,
};

export const PREF_KEYS = Object.keys(DEFAULT_PREFS) as (keyof Prefs)[];
export const prefSettingKey = (key: keyof Prefs) => `pref.${key}`;

/** A missing or damaged value falls back to its default. */
export function readPref<K extends keyof Prefs>(key: K, raw: string | null): Prefs[K] {
  const fallback = DEFAULT_PREFS[key];
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw) as Prefs[K];
    if (typeof value !== typeof fallback || Array.isArray(value) !== Array.isArray(fallback) || value === null) return fallback;
    return typeof fallback === 'object' && !Array.isArray(fallback) ? { ...(fallback as object), ...(value as object) } as Prefs[K] : value;
  } catch {
    return fallback;
  }
}

/** Card ids in display order, plus the hidden ones. */
export function arrangeCards<T extends { id: string }>(cards: T[], layout: CardLayout): { shown: T[]; hidden: T[] } {
  const rank = (c: T) => {
    const i = layout.order.indexOf(c.id);
    return i === -1 ? layout.order.length + cards.indexOf(c) : i;
  };
  const sorted = [...cards].sort((a, b) => rank(a) - rank(b));
  return { shown: sorted.filter((c) => !layout.hidden.includes(c.id)), hidden: sorted.filter((c) => layout.hidden.includes(c.id)) };
}
