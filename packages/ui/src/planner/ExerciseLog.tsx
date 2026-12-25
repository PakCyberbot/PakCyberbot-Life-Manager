import { type ReactNode, useEffect, useState } from 'react';
import { Check, Flame, History } from 'lucide-react';
import clsx from 'clsx';
import { doneDates, useDailyLogsStore } from '@life-manager/core';
import { habitStats, toLocalDateKey, type Exercise } from '@life-manager/shared';
import { YearHeatmap } from './bits';

/** An exercise with its streak, a tick for today and its past year. */
export function ExerciseRow({ exercise, canTick, detail, picture, actions }: { exercise: Exercise; canTick: boolean; detail?: ReactNode; picture?: ReactNode; actions?: ReactNode }) {
  const { doneByRef, loaded, fetch, setDone } = useDailyLogsStore();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!loaded) void fetch();
  }, [loaded, fetch]);
  const today = toLocalDateKey(new Date());
  const done = doneDates(doneByRef, exercise.id);
  const stats = habitStats(exercise, done, today);
  const isDone = done.has(today);
  const info = [exercise.category, exercise.durationMinutes ? `${exercise.durationMinutes} min` : '', exercise.sets && exercise.reps ? `${exercise.sets}×${exercise.reps}` : '', exercise.notes ?? ''].filter(Boolean).join(' · ');
  return (
    <div className="rounded-lg bg-background px-3 py-2.5">
      <div className="flex items-center gap-3">
        {canTick && (
          <button
            onClick={() => void setDone(exercise.id, today, !isDone)}
            aria-pressed={isDone}
            aria-label={`${exercise.name} done today`}
            className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border', isDone ? 'border-transparent bg-accentHealth text-white' : 'border-border hover:border-accentHealth')}
          >
            {isDone && <Check size={16} />}
          </button>
        )}
        {picture}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{exercise.name}</p>
          <p className="truncate text-xs text-muted first-letter:uppercase">{detail ?? info}</p>
        </div>
        {stats.current > 0 && (
          <span className="flex shrink-0 items-center gap-1 text-xs" title={`${stats.current} times in a row, best ${stats.best}`}>
            <Flame size={13} className="text-orange-500" /> {stats.current}
          </span>
        )}
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`History of ${exercise.name}`} title="History" className="shrink-0 p-1 text-muted hover:text-foreground">
          <History size={14} />
        </button>
        {actions}
      </div>
      {open && (
        <div className="mt-3 border-t border-border pt-3">
          <YearHeatmap done={done} color="emerald" label={exercise.name} />
        </div>
      )}
    </div>
  );
}
