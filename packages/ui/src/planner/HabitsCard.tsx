import { useEffect } from 'react';
import { Check, Flame } from 'lucide-react';
import clsx from 'clsx';
import { doneDates, useDailyLogsStore, useHabitsStore } from '@life-manager/core';
import { habitStats, toLocalDateKey } from '@life-manager/shared';
import { eventColor } from '../components/calendar/eventColors';
import { Card } from '../components/ui/Card';

/** The dashboard's habits to tick off today, or null when there are none to show. */
export function useHabitsCard(onOpen: () => void) {
  const { items, loaded, fetch } = useHabitsStore();
  const logs = useDailyLogsStore();
  useEffect(() => {
    if (!loaded) void fetch();
    if (!logs.loaded) void logs.fetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const today = toLocalDateKey(new Date());
  const due = items
    .filter((h) => !h.archived)
    .map((habit) => {
      const done = doneDates(logs.doneByRef, habit.id);
      return { habit, doneToday: done.has(today), stats: habitStats(habit, done, today) };
    })
    .filter((h) => h.doneToday || h.stats.dueToday);
  if (due.length === 0) return null;
  return (
    <Card className="p-5">
      <button onClick={onOpen} className="mb-3 flex w-full items-baseline justify-between text-left">
        <h3 className="text-sm font-semibold">Habits</h3>
        <span className="text-xs text-muted">
          {due.filter((h) => h.doneToday).length} of {due.length} today
        </span>
      </button>
      <div className="flex flex-wrap gap-2">
        {due.map(({ habit, doneToday, stats }) => (
          <button
            key={habit.id}
            aria-pressed={doneToday}
            onClick={() => void logs.setDone(habit.id, today, !doneToday)}
            className={clsx('flex min-h-[2.5rem] max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors', doneToday ? 'border-transparent bg-primary/15' : 'border-border hover:border-primary')}
          >
            <span className={clsx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white', doneToday ? eventColor(habit.color).className : 'border-2 border-border')}>{doneToday && <Check size={13} />}</span>
            <span className="truncate">{habit.title}</span>
            {stats.current > 1 && (
              <span className={clsx('flex shrink-0 items-center gap-0.5 text-xs', stats.atRisk && !doneToday ? 'text-amber-500' : 'text-muted')}>
                <Flame size={12} /> {stats.current}
              </span>
            )}
          </button>
        ))}
      </div>
    </Card>
  );
}
