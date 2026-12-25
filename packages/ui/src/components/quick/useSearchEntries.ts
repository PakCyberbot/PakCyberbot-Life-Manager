import { useEffect, useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import { BookOpen, Cake, CheckSquare, Flag, Globe, Play } from 'lucide-react';
import {
  useBillsStore,
  useBirthdaysStore,
  useHabitsStore,
  useInboxStore,
  useLoansStore,
  useNotesStore,
  usePeopleStore,
  useSavingTargetsStore,
  useBooksStore,
  useCalendarStore,
  useEarningWaysStore,
  useEntertainmentStore,
  useGoalsStore,
  useHealthStore,
  useMilestonesStore,
  useMindMapsStore,
  useMoneyStore,
  useSettingsStore,
  useTasksStore,
  useUiFocusStore,
  useVideosStore,
  useWebLinksStore,
} from '@life-manager/core';
import { formatDate, type ToggleableSectionId } from '@life-manager/shared';
import { SECTIONS } from '../../sections';

export interface SearchEntry {
  key: string;
  title: string;
  /** Shown after the title and searched too: "Task · Finish course". */
  detail: string;
  icon: LucideIcon;
  tone: string;
  section: ToggleableSectionId;
  /** Points the section at this item; the caller then opens the section. */
  focus?: () => void;
}

/** Everything findable, from every section that's switched on. Loads what isn't loaded yet. */
export function useSearchEntries(): SearchEntry[] {
  const { goals, loaded: goalsLoaded, fetchGoals } = useGoalsStore();
  const { byGoalId, fetchAll: fetchMilestones } = useMilestonesStore();
  const { tasks, loaded: tasksLoaded, fetchTasks } = useTasksStore();
  const { events, loaded: eventsLoaded, fetchEvents } = useCalendarStore();
  const { birthdays, loaded: birthdaysLoaded, fetchBirthdays } = useBirthdaysStore();
  const { books, loaded: booksLoaded, fetchBooks } = useBooksStore();
  const { videos, loaded: videosLoaded, fetchVideos } = useVideosStore();
  const { webLinks, loaded: linksLoaded, fetchWebLinks } = useWebLinksStore();
  const { maps, loaded: mapsLoaded, fetchMaps } = useMindMapsStore();
  const { wishlist, loaded: moneyLoaded, fetchAll: fetchMoney } = useMoneyStore();
  const { items: entertainment, loaded: entertainmentLoaded, fetchItems: fetchEntertainment } = useEntertainmentStore();
  const { items: earning, loaded: earningLoaded, fetchItems: fetchEarning } = useEarningWaysStore();
  const { exercises, appointments, foods, loaded: healthLoaded, fetchAll: fetchHealth } = useHealthStore();
  const habits = useHabitsStore();
  const notes = useNotesStore();
  const people = usePeopleStore();
  const inbox = useInboxStore();
  const bills = useBillsStore();
  const loans = useLoansStore();
  const targets = useSavingTargetsStore();
  const enabled = useSettingsStore((s) => s.enabledSections);

  useEffect(() => {
    if (!goalsLoaded) void fetchGoals();
    void fetchMilestones();
    if (!tasksLoaded) void fetchTasks();
    if (!eventsLoaded) void fetchEvents();
    if (!birthdaysLoaded) void fetchBirthdays();
    if (!booksLoaded) void fetchBooks();
    if (!videosLoaded) void fetchVideos();
    if (!linksLoaded) void fetchWebLinks();
    if (!mapsLoaded) void fetchMaps();
    if (!moneyLoaded) void fetchMoney();
    if (!entertainmentLoaded) void fetchEntertainment();
    if (!earningLoaded) void fetchEarning();
    if (!healthLoaded) void fetchHealth();
    for (const s of [habits, notes, people, inbox, bills, loans, targets]) if (!s.loaded) void s.fetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return useMemo(() => {
    const ui = useUiFocusStore.getState();
    const goalTitle = new Map(goals.map((g) => [g.id, g.title]));
    const out: SearchEntry[] = [];
    const add = (section: ToggleableSectionId, id: string, title: string, detail: string, focus?: () => void, icon?: LucideIcon) => {
      if (enabled[section] === false) return;
      out.push({ key: `${section}:${detail}:${id}`, title, detail, section, focus, icon: icon ?? SECTIONS[section].icon, tone: SECTIONS[section].text });
    };
    for (const g of goals) add('goals', g.id, g.title, 'Goal', () => ui.setGoalFocus(g.id));
    for (const m of Object.values(byGoalId).flat()) {
      if (goalTitle.has(m.goalId)) add('goals', m.id, m.title, `Milestone · ${goalTitle.get(m.goalId)}`, () => ui.setGoalFocus(m.goalId), Flag);
    }
    for (const t of tasks) {
      const goalId = t.linkedGoalId && goalTitle.has(t.linkedGoalId) ? t.linkedGoalId : null;
      add('goals', t.id, t.title, `${t.status === 'done' ? 'Finished task' : 'Task'}${goalId ? ` · ${goalTitle.get(goalId)}` : ''}`, goalId ? () => ui.setGoalFocus(goalId) : undefined, CheckSquare);
    }
    for (const e of events) add('calendar', e.id, e.title, `Event · ${formatDate(e.startAt)}`, () => ui.setEventFocus(e.id));
    for (const b of birthdays) add('calendar', b.id, b.name, 'Birthday', undefined, Cake);
    for (const b of books) add('library', b.id, b.title, 'Book', () => ui.setLibraryFocus({ type: 'book', id: b.id }), BookOpen);
    for (const v of videos) add('library', v.id, v.title, 'Video', () => ui.setLibraryFocus({ type: 'video', id: v.id }), Play);
    for (const l of webLinks) add('library', l.id, l.title, 'Web link', () => ui.setLibraryFocus({ type: 'webLink', id: l.id }), Globe);
    for (const m of maps) add('mindMaps', m.id, m.title, 'Mind map', () => ui.setMindMapFocus(m.id));
    for (const w of wishlist) add('money', w.id, w.title, 'Wishlist');
    for (const i of entertainment) add('entertainment', i.id, i.title, 'Entertainment');
    for (const i of earning) add('earningWays', i.id, i.title, 'Earning way');
    for (const e of exercises) add('health', e.id, e.name, 'Exercise');
    for (const a of appointments) add('health', a.id, a.doctorName, `Appointment · ${formatDate(a.appointmentAt)}`);
    for (const f of foods) add('health', f.id, f.name, 'Food');
    for (const h of habits.items) add('habits', h.id, h.title, 'Habit');
    for (const n of notes.items) add('notes', n.id, n.title || 'Untitled note', 'Note', () => ui.setNoteFocus(n.id));
    for (const p of people.items) add('people', p.id, p.name, p.relation ? `Person · ${p.relation}` : 'Person');
    for (const i of inbox.items) add('inbox', i.id, i.text, 'Inbox');
    for (const b of bills.items) add('money', b.id, b.name, 'Bill');
    for (const l of loans.items) if (!l.settledAt) add('money', l.id, l.person, 'Loan');
    for (const t of targets.items) add('money', t.id, t.title, 'Saving target');
    return out;
  }, [goals, byGoalId, tasks, events, birthdays, books, videos, webLinks, maps, wishlist, entertainment, earning, exercises, appointments, foods, habits.items, notes.items, people.items, inbox.items, bills.items, loans.items, targets.items, enabled]);
}

/** Best matches first: starts with it, then a word starts with it, then contains it. Every word
 * typed has to appear somewhere in the title or detail. */
export function searchEntries<T extends { title: string; detail: string }>(entries: T[], query: string, limit = 30): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { entry: T; score: number }[] = [];
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    const all = `${title} ${entry.detail.toLowerCase()}`;
    if (!words.every((w) => all.includes(w))) continue;
    const first = words[0];
    const score = title.startsWith(first) ? 0 : ` ${title}`.includes(` ${first}`) ? 1 : title.includes(first) ? 2 : 3;
    scored.push({ entry, score: score + (entry.detail.startsWith('Finished') ? 0.5 : 0) });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.entry.title.length - b.entry.title.length)
    .slice(0, limit)
    .map((s) => s.entry);
}
