import { useEffect, useMemo } from 'react';
import { Check, CheckSquare, Flag, HandCoins, Receipt, Stethoscope, Target, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useBillsStore, useGoalsStore, useHealthStore, useLoansStore, useMilestonesStore, useSettingsStore, useTasksStore, useUiFocusStore } from '@life-manager/core';
import { DATED_KINDS, datedItems, type DatedItem, type DatedKind, type ToggleableSectionId } from '@life-manager/shared';

const LOOK: Record<DatedKind, { icon: LucideIcon; text: string }> = {
  task: { icon: CheckSquare, text: 'text-accentTasks' },
  milestone: { icon: Flag, text: 'text-accentGoals' },
  goal: { icon: Target, text: 'text-accentGoals' },
  appointment: { icon: Stethoscope, text: 'text-accentHealth' },
  bill: { icon: Receipt, text: 'text-accentMoney' },
  loan: { icon: HandCoins, text: 'text-accentMoney' },
};

/** Tasks, goals, bills and so on that have a date, without the kinds the user switched off. */
export function useDatedItems(): DatedItem[] {
  const { tasks, loaded: tasksLoaded, fetchTasks } = useTasksStore();
  const { goals, loaded: goalsLoaded, fetchGoals } = useGoalsStore();
  const { byGoalId, fetchAll: fetchMilestones } = useMilestonesStore();
  const { appointments, loaded: healthLoaded, fetchAll: fetchHealth } = useHealthStore();
  const bills = useBillsStore();
  const loans = useLoansStore();
  const hidden = useSettingsStore((s) => s.prefs.calendarHidden);
  const enabled = useSettingsStore((s) => s.enabledSections);

  useEffect(() => {
    if (!tasksLoaded) void fetchTasks();
    if (!goalsLoaded) void fetchGoals();
    void fetchMilestones();
    if (!healthLoaded) void fetchHealth();
    if (!bills.loaded) void bills.fetch();
    if (!loans.loaded) void loans.fetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return useMemo(
    () =>
      datedItems(
        { tasks, goals, milestones: Object.values(byGoalId).flat(), appointments, bills: bills.items, loans: loans.items },
        [...hidden, ...DATED_KINDS.filter((k) => enabled[k.section] === false).map((k) => k.id)]
      ),
    [tasks, goals, byGoalId, appointments, bills.items, loans.items, hidden, enabled]
  );
}

/** Which of the other sections' dates the calendar shows. */
export function DatedFilter() {
  const hidden = useSettingsStore((s) => s.prefs.calendarHidden);
  const enabled = useSettingsStore((s) => s.enabledSections);
  const setPref = useSettingsStore((s) => s.setPref);
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Also show">
      {DATED_KINDS.filter((k) => enabled[k.section] !== false).map((k) => {
        const on = !hidden.includes(k.id);
        const { icon: Icon, text } = LOOK[k.id];
        return (
          <button
            key={k.id}
            aria-pressed={on}
            onClick={() => void setPref('calendarHidden', on ? [...hidden, k.id] : hidden.filter((h) => h !== k.id))}
            className={clsx(
              'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
              on ? 'border-border bg-surface text-foreground' : 'border-dashed border-border text-muted line-through decoration-muted/60'
            )}
          >
            <Icon size={12} className={on ? text : undefined} /> {k.label}
          </button>
        );
      })}
    </div>
  );
}

const SECTION_OF = Object.fromEntries(DATED_KINDS.map((k) => [k.id, k.section])) as Record<DatedKind, ToggleableSectionId>;

/** Opens the item where it lives. */
export function openDatedItem(item: DatedItem, onNavigate: (s: ToggleableSectionId) => void) {
  if (item.goalId) useUiFocusStore.getState().setGoalFocus(item.goalId);
  onNavigate(SECTION_OF[item.kind]);
}

export function datedDetail(item: DatedItem): string {
  const time = item.at?.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const what = { task: 'Task due', milestone: 'Milestone due', goal: 'Goal target', appointment: 'Doctor', bill: 'Bill due', loan: 'Loan due' }[item.kind];
  return time ? `${what} · ${time}` : what;
}

export function DatedLabel({ item, className }: { item: DatedItem; className?: string }) {
  const { icon: Icon, text } = LOOK[item.kind];
  return (
    <span className={clsx('flex min-w-0 items-center gap-1', className)} title={`${item.title}\n${datedDetail(item)}`}>
      {item.done ? <Check size={11} className="shrink-0 text-primary" /> : <Icon size={11} className={clsx('shrink-0', text)} />}
      <span className={clsx('truncate', item.done && 'text-muted line-through')}>{item.title}</span>
    </span>
  );
}
