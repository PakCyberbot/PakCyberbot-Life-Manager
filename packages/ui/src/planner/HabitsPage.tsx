import { useEffect, useState } from 'react';
import { Check, ChevronDown, Flame, Plus, Repeat } from 'lucide-react';
import clsx from 'clsx';
import { doneDates, useDailyLogsStore, useGoalsStore, useHabitsStore } from '@life-manager/core';
import { addDaysKey, DAY_NAMES, habitStats, parseLocalDate, toLocalDateKey, type Habit } from '@life-manager/shared';
import { eventColor } from '../components/calendar/eventColors';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Field, Input, Select } from '../components/ui/FormControls';
import { AreaField, ColorField, GoalField, Page, RowActions, YearHeatmap } from './bits';

const ALL_DAYS = '0,1,2,3,4,5,6';

function scheduleLabel(h: Habit) {
  if (h.timesPerWeek) return h.timesPerWeek === 1 ? 'Once a week' : `${h.timesPerWeek} times a week`;
  const days = h.daysOfWeek.split(',').map(Number);
  return days.length === 7 ? 'Every day' : days.map((d) => DAY_NAMES[d].slice(0, 3)).join(', ');
}

export function HabitsPage({ onBack }: { onBack?: () => void }) {
  const { items: habits, loaded, fetch, update, remove } = useHabitsStore();
  const logs = useDailyLogsStore();
  const { goals, loaded: goalsLoaded, fetchGoals } = useGoalsStore();
  const [form, setForm] = useState<{ habit: Habit | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) void fetch();
    if (!logs.loaded) void logs.fetch();
    if (!goalsLoaded) void fetchGoals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const today = toLocalDateKey(new Date());
  const week = Array.from({ length: 7 }, (_, i) => addDaysKey(today, i - 6));
  const active = habits.filter((h) => !h.archived);
  const archived = habits.filter((h) => h.archived);

  const row = (h: Habit) => {
    const done = doneDates(logs.doneByRef, h.id);
    const stats = habitStats(h, done, today);
    const goal = goals.find((g) => g.id === h.goalId);
    const open = openId === h.id;
    return (
      <Card key={h.id} className="p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button onClick={() => setOpenId(open ? null : h.id)} aria-expanded={open} className="flex min-w-[9rem] flex-1 items-center gap-3 text-left">
            <span className={clsx('h-3 w-3 shrink-0 rounded-full', eventColor(h.color).className)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{h.title}</span>
              <span className="block truncate text-xs text-muted">
                {scheduleLabel(h)}
                {h.timesPerWeek ? `, ${stats.doneThisWeek} done this week` : ''}
                {goal ? ` · ${goal.title}` : ''}
              </span>
            </span>
          </button>
          <span className={clsx('flex w-24 items-center gap-1.5 text-sm', stats.current > 0 ? 'font-medium' : 'text-muted')} title={`Best: ${stats.best} ${stats.unit}s`}>
            <Flame size={15} className={stats.current > 0 ? 'text-orange-500' : ''} /> {stats.current} {stats.unit}
            {stats.current === 1 ? '' : 's'}
          </span>
          <div className="flex gap-1">
            {week.map((d) => {
              const on = done.has(d);
              const planned = !!h.timesPerWeek || h.daysOfWeek.split(',').includes(String(parseLocalDate(d).getDay()));
              const name = parseLocalDate(d).toLocaleDateString(undefined, { weekday: 'long' });
              return (
                <button
                  key={d}
                  onClick={() => void logs.setDone(h.id, d, !on)}
                  aria-pressed={on}
                  aria-label={`${h.title}, ${d === today ? 'today' : name}`}
                  className="flex w-9 flex-col items-center gap-1 text-[10px] text-muted"
                >
                  <span className={d === today ? 'font-semibold text-foreground' : ''}>{name.slice(0, 2)}</span>
                  <span
                    className={clsx(
                      'flex h-8 w-8 items-center justify-center rounded-lg border',
                      on ? `${eventColor(h.color).className} border-transparent text-white` : planned ? 'border-border' : 'border-dashed border-border/60',
                      d === today && !on && '!border-primary'
                    )}
                  >
                    {on && <Check size={16} />}
                  </span>
                </button>
              );
            })}
          </div>
          <button onClick={() => setOpenId(open ? null : h.id)} aria-label={open ? 'Hide history' : 'Show history'} className="p-1 text-muted">
            <ChevronDown size={16} className={clsx('transition-transform', open && 'rotate-180')} />
          </button>
        </div>
        {stats.atRisk && <p className="mt-2 text-xs text-amber-500">Missed last time. Do it today and your streak carries on.</p>}
        {open && (
          <div className="mt-4 border-t border-border pt-4">
            <YearHeatmap done={done} color={h.color} label={h.title} />
            <div className="mt-2 flex items-center justify-between">
              <p className="text-xs text-muted">
                Best streak: {stats.best} {stats.unit}
                {stats.best === 1 ? '' : 's'}
              </p>
              <span className="flex items-center">
                <Button size="sm" variant="ghost" onClick={() => void update(h.id, { archived: h.archived ? 0 : 1 })}>
                  {h.archived ? 'Bring back' : 'Archive'}
                </Button>
                <RowActions name={h.title} onEdit={() => setForm({ habit: h })} onRemove={() => void remove(h.id)} />
              </span>
            </div>
          </div>
        )}
      </Card>
    );
  };

  return (
    <Page
      title="Habits"
      subtitle="Miss a day and nothing breaks. Just never miss twice."
      onBack={onBack}
      action={
        <Button onClick={() => setForm({ habit: null })}>
          <Plus size={16} /> New habit
        </Button>
      }
    >
      {loaded && active.length === 0 ? (
        <EmptyState icon={<Repeat size={28} />} title="No habits yet" description="Start with one that takes two minutes." />
      ) : (
        <div className="space-y-3">{active.map(row)}</div>
      )}
      {archived.length > 0 && (
        <details>
          <summary className="mb-3 cursor-pointer text-sm text-muted">Archived ({archived.length})</summary>
          <div className="space-y-3">{archived.map(row)}</div>
        </details>
      )}
      {form && <HabitDialog habit={form.habit} onClose={() => setForm(null)} />}
    </Page>
  );
}

function HabitDialog({ habit, onClose }: { habit: Habit | null; onClose: () => void }) {
  const { add, update } = useHabitsStore();
  const [title, setTitle] = useState(habit?.title ?? '');
  const [color, setColor] = useState(habit?.color ?? 'emerald');
  const [mode, setMode] = useState<'days' | 'count'>(habit?.timesPerWeek ? 'count' : 'days');
  const [days, setDays] = useState(() => new Set((habit?.daysOfWeek ?? ALL_DAYS).split(',').map(Number)));
  const [times, setTimes] = useState(habit?.timesPerWeek ?? 3);
  const [goalId, setGoalId] = useState(habit?.goalId ?? null);
  const [areaId, setAreaId] = useState(habit?.areaId ?? null);
  const ready = title.trim() && (mode === 'count' || days.size > 0);

  const save = async () => {
    if (!ready) return;
    const values = {
      title: title.trim(),
      color,
      daysOfWeek: mode === 'days' ? [...days].sort().join(',') : ALL_DAYS,
      timesPerWeek: mode === 'count' ? times : null,
      goalId,
      areaId,
    };
    if (habit) await update(habit.id, values);
    else await add({ ...values, archived: 0 });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={habit ? 'Edit habit' : 'New habit'}>
      <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label="Habit">
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Read ten pages" />
        </Field>
        <Field label="How often">
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'days' | 'count')}>
            <option value="days">On certain days</option>
            <option value="count">A number of times a week</option>
          </Select>
        </Field>
        {mode === 'days' ? (
          <div className="flex gap-1.5" role="group" aria-label="Days">
            {DAY_NAMES.map((name, d) => (
              <button
                key={name}
                type="button"
                aria-pressed={days.has(d)}
                aria-label={name}
                onClick={() => {
                  const next = new Set(days);
                  if (!next.delete(d)) next.add(d);
                  setDays(next);
                }}
                className={clsx('h-9 flex-1 rounded-lg border text-xs font-medium', days.has(d) ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted')}
              >
                {name.slice(0, 2)}
              </button>
            ))}
          </div>
        ) : (
          <Field label="Times a week">
            <Select value={times} onChange={(e) => setTimes(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
        )}
        <GoalField value={goalId} onChange={setGoalId} />
        <AreaField value={areaId} onChange={setAreaId} />
        <ColorField value={color} onChange={setColor} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!ready}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
