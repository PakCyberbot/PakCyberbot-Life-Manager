import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Cake, CalendarDays, CheckCircle2, Dumbbell, Flag, Plus, Stethoscope, Target } from 'lucide-react';
import clsx from 'clsx';
import {
  useBirthdaysStore,
  useCalendarStore,
  useGoalsStore,
  useHealthStore,
  useMilestonesStore,
  useQuickAddStore,
  useSettingsStore,
  useTasksStore,
  useTimeTableStore,
  useUiFocusStore,
} from '@life-manager/core';
import { buildToday, formatMinutes, occurrenceTimeLabel, type DueItem, type Today } from '@life-manager/shared';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { DueText } from '../ui/DueText';
import { eventColor } from '../calendar/eventColors';

/** Today's picture, kept current: loads whatever isn't loaded and moves on with the clock. */
export function useToday(): Today {
  const { goals, loaded: goalsLoaded, fetchGoals } = useGoalsStore();
  const { byGoalId, fetchAll: fetchMilestones } = useMilestonesStore();
  const { tasks, loaded: tasksLoaded, fetchTasks } = useTasksStore();
  const { events, loaded: eventsLoaded, fetchEvents } = useCalendarStore();
  const { birthdays, loaded: birthdaysLoaded, fetchBirthdays } = useBirthdaysStore();
  const { exercises, appointments, loaded: healthLoaded, fetchAll: fetchHealth } = useHealthStore();
  const { slots, activeTableId, loaded: slotsLoaded, fetchAll: fetchTimeTable } = useTimeTableStore();
  const enabled = useSettingsStore((s) => s.enabledSections);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!goalsLoaded) void fetchGoals();
    void fetchMilestones();
    if (!tasksLoaded) void fetchTasks();
    if (!eventsLoaded) void fetchEvents();
    if (!birthdaysLoaded) void fetchBirthdays();
    if (!healthLoaded) void fetchHealth();
    if (!slotsLoaded) void fetchTimeTable();
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return useMemo(() => {
    const on = <T,>(section: 'goals' | 'calendar' | 'health' | 'timeTable', list: T[]) => (enabled[section] === false ? [] : list);
    return buildToday(
      {
        tasks: on('goals', tasks),
        goals: on('goals', goals),
        milestones: on('goals', Object.values(byGoalId).flat()),
        events: on('calendar', events),
        birthdays: on('calendar', birthdays),
        exercises: on('health', exercises),
        appointments: on('health', appointments),
        slots: on('timeTable', slots.filter((s) => s.tableId === activeTableId)),
      },
      now
    );
  }, [tasks, goals, byGoalId, events, birthdays, exercises, appointments, slots, activeTableId, enabled, now]);
}

type TodayTarget = 'goals' | 'calendar' | 'health' | 'timeTable';

export function TodayPanel({ onNavigate }: { onNavigate: (s: TodayTarget) => void }) {
  const today = useToday();
  const openQuickAdd = useQuickAddStore((s) => s.openQuickAdd);
  const { currentSlot, nextSlot } = today;
  const openEvent = (id: string) => {
    useUiFocusStore.getState().setEventFocus(id);
    onNavigate('calendar');
  };
  const due = [...today.overdue, ...today.dueToday];
  const plans = today.events.length + today.appointments.length + today.birthdays.length + today.exercises.length;

  return (
    <Card className="overflow-hidden">
      {(currentSlot || nextSlot) && (
        <button
          onClick={() => onNavigate('timeTable')}
          className="flex w-full flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-border bg-gradient-to-r from-primary/15 to-transparent px-5 py-4 text-left"
        >
          <span className="min-w-0">
            <span className="block text-xs text-muted">{currentSlot ? 'Right now' : 'Free time'}</span>
            <span className="block truncate text-xl font-semibold tracking-tight">
              {currentSlot ? currentSlot.slot.label : `Until ${nextSlot!.slot.startTime}`}
            </span>
            {currentSlot && (
              <span className="text-xs text-muted">
                {formatMinutes(currentSlot.minutesLeft)} left, until {currentSlot.slot.endTime}
              </span>
            )}
          </span>
          {nextSlot && (
            <span className="min-w-0 text-sm text-muted">
              Next: <span className="font-medium text-foreground">{nextSlot.slot.label}</span> in {formatMinutes(nextSlot.minutesUntil)}
            </span>
          )}
        </button>
      )}
      <div className="grid gap-x-8 gap-y-5 p-5 md:grid-cols-2">
        <section>
          <h3 className="mb-2 text-sm font-semibold">
            To do
            {today.overdue.length > 0 && <span className="ml-2 text-xs font-medium text-red-500">{today.overdue.length} late</span>}
          </h3>
          {due.length === 0 ? (
            <div className="space-y-2.5">
              <p className="flex items-center gap-2 text-sm text-muted">
                <CheckCircle2 size={15} className="text-emerald-500" /> Nothing due today.
              </p>
              <Button size="sm" variant="outline" onClick={() => openQuickAdd({ kind: 'task' })}>
                <Plus size={13} /> Add a task
              </Button>
            </div>
          ) : (
            <div className="space-y-0.5">
              {due.slice(0, 7).map((d) => (
                <DueRow key={`${d.kind}:${d.id}`} item={d} onNavigate={onNavigate} />
              ))}
              {due.length > 7 && (
                <button onClick={() => onNavigate('goals')} className="pt-1 text-xs font-medium text-muted hover:text-foreground">
                  {due.length - 7} more
                </button>
              )}
            </div>
          )}
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold">Today's plans</h3>
          {plans === 0 && <p className="text-sm text-muted">No events, appointments or exercises.</p>}
          <div className="space-y-0.5">
            {today.birthdays.map(({ birthday, age }) => (
              <PlanRow key={birthday.id} icon={<Cake size={15} className="text-accentLibrary" />} onClick={() => onNavigate('calendar')}>
                {birthday.name}'s birthday{age ? `, turning ${age}` : ''}
              </PlanRow>
            ))}
            {today.events.map((o) => (
              <PlanRow
                key={o.event.id}
                icon={<span className={clsx('h-2.5 w-2.5 rounded-full', eventColor(o.event.color).className)} />}
                time={occurrenceTimeLabel(o)}
                done={o.end < new Date()}
                onClick={() => openEvent(o.event.id)}
              >
                {o.event.title}
              </PlanRow>
            ))}
            {today.appointments.map((a) => (
              <PlanRow
                key={a.id}
                icon={<Stethoscope size={15} className="text-accentHealth" />}
                time={new Date(a.appointmentAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                onClick={() => onNavigate('health')}
              >
                {a.doctorName}
              </PlanRow>
            ))}
            {today.exercises.map((e) => (
              <PlanRow
                key={e.id}
                icon={<Dumbbell size={15} className="text-accentHealth" />}
                time={e.durationMinutes ? formatMinutes(e.durationMinutes) : undefined}
                onClick={() => onNavigate('health')}
              >
                {e.name}
              </PlanRow>
            ))}
          </div>
        </section>
      </div>
    </Card>
  );
}

function DueRow({ item, onNavigate }: { item: DueItem; onNavigate: (s: TodayTarget) => void }) {
  const open = () => {
    if (item.goalId) useUiFocusStore.getState().setGoalFocus(item.goalId);
    onNavigate('goals');
  };
  const finish = () => {
    if (item.kind === 'task') void useTasksStore.getState().setStatus(item.id, 'done');
    else void useMilestonesStore.getState().toggleMilestone(item.goalId!, item.id);
  };
  return (
    <div className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 hover:bg-background">
      {item.kind === 'goal' ? (
        <Target size={16} className="shrink-0 text-accentGoals" />
      ) : (
        <input type="checkbox" checked={false} onChange={finish} aria-label={`Done: ${item.title}`} className="h-4 w-4 shrink-0 accent-[rgb(var(--color-primary))]" />
      )}
      <button onClick={open} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm">
        <span className="truncate">{item.title}</span>
        {item.kind === 'milestone' && <Flag size={12} className="shrink-0 text-muted" aria-label="Milestone" />}
      </button>
      <DueText date={item.dueDate} className="shrink-0 text-xs text-muted" />
    </div>
  );
}

function PlanRow({ icon, time, done, onClick, children }: { icon: ReactNode; time?: string; done?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className={clsx('-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-background', done && 'opacity-50')}>
      <span className="flex w-4 shrink-0 justify-center">{icon ?? <CalendarDays size={15} />}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {time && <span className="shrink-0 text-xs text-muted">{time}</span>}
    </button>
  );
}
