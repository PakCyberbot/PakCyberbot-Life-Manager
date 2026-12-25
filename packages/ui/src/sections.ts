import {
  Banknote,
  Briefcase,
  CalendarClock,
  CalendarDays,
  Clapperboard,
  FolderTree,
  HeartPulse,
  Inbox,
  LayoutDashboard,
  Library,
  Network,
  Newspaper,
  NotebookPen,
  Repeat,
  Settings,
  Sunrise,
  Target,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { TOGGLEABLE_SECTIONS, type ToggleableSectionId } from '@life-manager/shared';

// The one list of sections: name, icon, colour and group, for both apps. Anything that lists
// sections (sidebar, phone's More page, search, Settings) reads it from here.

export type SectionGroup = 'Plan' | 'Money' | 'Learn' | 'Life' | 'Tools';
export const SECTION_GROUPS: SectionGroup[] = ['Plan', 'Money', 'Learn', 'Life', 'Tools'];

export interface SectionMeta {
  label: string;
  icon: LucideIcon;
  group: SectionGroup;
  /** Class names are written out in full because Tailwind only finds whole ones. */
  text: string;
  tint: string;
}

export const SECTIONS: Record<ToggleableSectionId, SectionMeta> = {
  goals: { label: 'Goals', icon: Target, group: 'Plan', text: 'text-accentGoals', tint: 'bg-accentGoals/10' },
  calendar: { label: 'Calendar', icon: CalendarDays, group: 'Plan', text: 'text-accentCalendar', tint: 'bg-accentCalendar/10' },
  timeTable: { label: 'Time Table', icon: CalendarClock, group: 'Plan', text: 'text-accentTimeTable', tint: 'bg-accentTimeTable/10' },
  inbox: { label: 'Inbox', icon: Inbox, group: 'Plan', text: 'text-accentInbox', tint: 'bg-accentInbox/10' },
  habits: { label: 'Habits', icon: Repeat, group: 'Plan', text: 'text-accentHabits', tint: 'bg-accentHabits/10' },
  review: { label: 'Review', icon: Sunrise, group: 'Plan', text: 'text-accentReview', tint: 'bg-accentReview/10' },
  money: { label: 'Savings', icon: Wallet, group: 'Money', text: 'text-accentMoney', tint: 'bg-accentMoney/10' },
  earningWays: { label: 'Earning Ways', icon: Banknote, group: 'Money', text: 'text-accentEarning', tint: 'bg-accentEarning/10' },
  jobs: { label: 'Jobs', icon: Briefcase, group: 'Money', text: 'text-accentJobs', tint: 'bg-accentJobs/10' },
  library: { label: 'Library', icon: Library, group: 'Learn', text: 'text-accentLibrary', tint: 'bg-accentLibrary/10' },
  mindMaps: { label: 'Mind Maps', icon: Network, group: 'Learn', text: 'text-accentMindMaps', tint: 'bg-accentMindMaps/10' },
  news: { label: 'News & Updates', icon: Newspaper, group: 'Learn', text: 'text-accentNews', tint: 'bg-accentNews/10' },
  notes: { label: 'Notes', icon: NotebookPen, group: 'Learn', text: 'text-accentNotes', tint: 'bg-accentNotes/10' },
  health: { label: 'Health', icon: HeartPulse, group: 'Life', text: 'text-accentHealth', tint: 'bg-accentHealth/10' },
  entertainment: { label: 'Entertainment', icon: Clapperboard, group: 'Life', text: 'text-accentEntertainment', tint: 'bg-accentEntertainment/10' },
  people: { label: 'People', icon: Users, group: 'Life', text: 'text-accentPeople', tint: 'bg-accentPeople/10' },
  fileManager: { label: 'File Manager', icon: FolderTree, group: 'Tools', text: 'text-accentFiles', tint: 'bg-accentFiles/10' },
};

const ALWAYS_ON: Record<'dashboard' | 'settings', SectionMeta> = {
  dashboard: { label: 'Dashboard', icon: LayoutDashboard, group: 'Plan', text: 'text-primary', tint: 'bg-primary/10' },
  settings: { label: 'Settings', icon: Settings, group: 'Tools', text: 'text-primary', tint: 'bg-primary/10' },
};

export const sectionMeta = (id: ToggleableSectionId | 'dashboard' | 'settings'): SectionMeta =>
  id === 'dashboard' || id === 'settings' ? ALWAYS_ON[id] : SECTIONS[id];

/** Every section in the user's own order, grouped. New ones that aren't in a saved order yet go
 * last in their usual group. */
export function arrangeSections(order: string[], groupOf: Record<string, string>): { group: SectionGroup; ids: ToggleableSectionId[] }[] {
  const known = order.filter((id): id is ToggleableSectionId => id in SECTIONS);
  const byDefault = SECTION_GROUPS.flatMap((g) => TOGGLEABLE_SECTIONS.filter((id) => SECTIONS[id].group === g));
  const all = [...known, ...byDefault.filter((id) => !known.includes(id))];
  const groupFor = (id: ToggleableSectionId) =>
    SECTION_GROUPS.includes(groupOf[id] as SectionGroup) ? (groupOf[id] as SectionGroup) : SECTIONS[id].group;
  return SECTION_GROUPS.map((group) => ({ group, ids: all.filter((id) => groupFor(id) === group) }));
}
