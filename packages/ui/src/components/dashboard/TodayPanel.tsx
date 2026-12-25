import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Cake, CalendarDays, CheckCircle2, Dumbbell, Flag, HandCoins, MessageCircle, Plus, Receipt, Stethoscope, Sunrise, Target } from 'lucide-react';
import clsx from 'clsx';
import {
  doneDates,
  useBillsStore,
  useBirthdaysStore,
  useDailyLogsStore,
  useLoansStore,
  usePeopleStore,
  useReviewsStore,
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
import { TopThree } from '../../planner/ReviewPage';
import { buildToday, formatDate, toLocalDateKey, formatMinutes, occurrenceTimeLabel, type DueItem, type Today } from '@life-manager/shared';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { SwipeRow } from '../ui/SwipeRow';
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
  const bills = useBillsStore();
  const loans = useLoansStore();
  const people = usePeopleStore();
  const reviews = useReviewsStore();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!goalsLoaded) void fetchGoals();
    void fetchMilestones();
    if (!tasksLoaded) void fetchTasks();
    if (!eventsLoaded) void fetchEvents();
    if (!birthdaysLoaded) void fetchBirthdays();
    if (!healthLoaded) void fetchHealth();
    if (!slotsLoaded) void fetchTimeTable();
    for (const s of [bills, loans, people, reviews]) if (!s.loaded) void s.fetch();
    const timer = setInterval(() => {
      setNow(new Date());
      useTimeTableStore.getState().refreshActiveTable();
    }, 30_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return useMemo(() => {
    const on = <T,>(section: TodayTarget, list: T[]) => (enabled[section] === false ? [] : list);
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
        bills: on('money', bills.items),
        loans: on('money', loans.items),
        people: on('people', people.items),
        reviews: on('review', reviews.reviews),
      },
      now
    );
  }, [tasks, goals, byGoalId, events, birthdays, exercises, appointments, slots, activeTableId, bills.items, loans.items, people.items, reviews.reviews, enabled, now]);
}

type TodayTarget = 'goals' | 'calendar' | 'health' | 'timeTable' | 'money' | 'people' | 'review';

export function TodayPanel({ onNavigate }: { onNavigate: (s: TodayTarget) => void }) {
  const today = useToday();
  const openQuickAdd = useQuickAddStore((s) => s.openQuickAdd);
  const { currentSlot, nextSlot } = today;
  const openEvent = (id: string) => {
    useUiFocusStore.getState().setEventFocus(id);
    onNavigate('calendar');
  };
  const due = [...today.overdue, ...today.dueToday];
  const plans = [today.events, today.appointments, today.birthdays, today.exercises, today.bills, today.loans, today.people].reduce((n, list) => n + list.length, 0);
  const reviewOn = useSettingsStore((s) => s.enabledSections.review !== false);
  const { doneByRef, loaded: logsLoaded, fetch: fetchLogs, setDone } = useDailyLogsStore();
  useEffect(() => {
    if (!logsLoaded) void fetchLogs();
  }, [logsLoaded, fetchLogs]);
  const todayKey = toLocalDateKey(new Date());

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
      {reviewOn && today.topThree.length > 0 && (
        <section className="border-b border-border p-5">
          <h3 className="mb-2 text-sm font-semibold">Top three</h3>
          <TopThree key={todayKey} type="day" date={todayKey} />
        </section>
      )}
      {reviewOn && today.topThree.length === 0 && (
        <button onClick={() => onNavigate('review')} className="flex w-full items-center gap-2 border-b border-border px-5 py-3 text-left text-sm text-muted hover:text-foreground">
          <Sunrise size={15} className="text-accentReview" /> Pick today's top three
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
          {plans === 0 && <p className="text-sm text-muted">Nothing planned.</p>}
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
            {today.exercises.map((e) => {
              const done = doneDates(doneByRef, e.id).has(todayKey);
              return (
                <div key={e.id} className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 hover:bg-background">
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() => void setDone(e.id, todayKey, !done)}
                    aria-label={`Done: ${e.name}`}
                    className="h-4 w-4 shrink-0 accent-[rgb(var(--color-primary))]"
                  />
                  <button onClick={() => onNavigate('health')} className={clsx('flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm', done && 'opacity-50')}>
                    <span className="truncate">{e.name}</span>
                    <Dumbbell size={12} className="shrink-0 text-accentHealth" aria-label="Exercise" />
                    {!!e.durationMinutes && <span className="ml-auto shrink-0 text-xs text-muted">{formatMinutes(e.durationMinutes)}</span>}
                  </button>
                </div>
              );
            })}
            {today.bills.map((b) => (
              <PlanRow key={b.id} icon={<Receipt size={15} className="text-accentMoney" />} time={b.nextDate === todayKey ? 'today' : b.nextDate < todayKey ? 'late' : formatDate(b.nextDate)} onClick={() => onNavigate('money')}>
                {b.name} bill
              </PlanRow>
            ))}
            {today.loans.map((l) => (
              <PlanRow key={l.id} icon={<HandCoins size={15} className="text-accentMoney" />} time={l.dueDate === todayKey ? 'today' : 'late'} onClick={() => onNavigate('money')}>
                {l.direction === 'lent' ? `${l.person} pays you back` : `Pay ${l.person} back`}
              </PlanRow>
            ))}
            {today.people.slice(0, 3).map((p) => (
              <PlanRow key={p.id} icon={<MessageCircle size={15} className="text-accentPeople" />} onClick={() => onNavigate('people')}>
                Get in touch with {p.name}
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
  const row = (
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
  if (item.kind === 'goal') return row;
  return (
    <div className="-mx-2">
      <SwipeRow onDone={finish} onDelete={item.kind === 'task' ? () => void useTasksStore.getState().removeTask(item.id) : undefined}>
        <div className="px-2">{row}</div>
      </SwipeRow>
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
