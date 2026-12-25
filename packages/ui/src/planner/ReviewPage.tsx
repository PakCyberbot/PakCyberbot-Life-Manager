import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import clsx from 'clsx';
import {
  doneDates,
  useDailyLogsStore,
  useGoalsStore,
  useHabitsStore,
  useInboxStore,
  useMoneyStore,
  useReviewsStore,
  useSettingsStore,
  useTasksStore,
  useUiFocusStore,
} from '@life-manager/core';
import {
  addDaysKey,
  formatCurrency,
  mondayOf,
  parseLocalDate,
  parseTopThree,
  toLocalDateKey,
  type Review,
  type ReviewType,
  type Task,
  type ToggleableSectionId,
  type TopItem,
  weekPrompt,
} from '@life-manager/shared';
import { AiRequest } from '../ai/AiRequest';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { DueText } from '../components/ui/DueText';
import { Field, Input, Textarea } from '../components/ui/FormControls';
import { ProgressBar } from '../components/ui/ProgressBar';
import { useRemembered } from '../lib/useRemembered';
import { AreasTab } from './AreasTab';
import { Page, Tabs, useSaveSoon } from './bits';
import { YearTab } from './YearTab';

type Tab = 'day' | 'week' | 'areas' | 'year';
type Go = (s: ToggleableSectionId) => void;

export function ReviewPage({ onBack, onNavigate }: { onBack?: () => void; onNavigate: Go }) {
  const [tab, setTab] = useRemembered<Tab>('review', 'day', ['day', 'week', 'areas', 'year']);
  const reviews = useReviewsStore();
  const tasks = useTasksStore();
  const goals = useGoalsStore();
  const habits = useHabitsStore();
  const logs = useDailyLogsStore();
  const inbox = useInboxStore();
  const money = useMoneyStore();
  useEffect(() => {
    if (!reviews.loaded) void reviews.fetch();
    if (!tasks.loaded) void tasks.fetchTasks();
    if (!goals.loaded) void goals.fetchGoals();
    if (!habits.loaded) void habits.fetch();
    if (!logs.loaded) void logs.fetch();
    if (!inbox.loaded) void inbox.fetch();
    if (!money.loaded) void money.fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Page title="Review" subtitle="A minute in the morning, two in the evening, ten on Sunday." onBack={onBack}>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'day', label: 'Day' },
          { id: 'week', label: 'Week' },
          { id: 'areas', label: 'Life areas' },
          { id: 'year', label: 'Year' },
        ]}
      />
      {/* Forms start from what's saved, so they wait for it. */}
      {(tab === 'day' || tab === 'week') && reviews.loaded && <Reviewer key={tab} type={tab} onNavigate={onNavigate} />}
      {tab === 'areas' && <AreasTab onNavigate={onNavigate} />}
      {tab === 'year' && <YearTab />}
    </Page>
  );
}

function Reviewer({ type, onNavigate }: { type: ReviewType; onNavigate: Go }) {
  const today = toLocalDateKey(new Date());
  const current = type === 'day' ? today : mondayOf(today);
  const [date, setDate] = useState(current);
  const step = type === 'day' ? 1 : 7;
  const long = (key: string) => parseLocalDate(key).toLocaleDateString(undefined, { weekday: type === 'day' ? 'long' : undefined, day: 'numeric', month: 'long' });
  const title = type === 'day' ? (date === today ? 'Today' : long(date)) : date === current ? 'This week' : `${long(date)} to ${long(addDaysKey(date, 6))}`;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" aria-label="Earlier" onClick={() => setDate(addDaysKey(date, -step))}>
          <ChevronLeft size={17} />
        </Button>
        <h2 className="min-w-[8rem] text-center text-sm font-semibold">{title}</h2>
        <Button size="icon" variant="ghost" aria-label="Later" disabled={date >= current} onClick={() => setDate(addDaysKey(date, step))}>
          <ChevronRight size={17} />
        </Button>
      </div>
      {type === 'day' ? <DayReview key={date} date={date} isToday={date === today} /> : <WeekReview key={date} monday={date} isCurrent={date === current} onNavigate={onNavigate} />}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </Card>
  );
}

function useReview(type: ReviewType, date: string) {
  const review = useReviewsStore((s) => s.reviews.find((r) => r.id === `${type}:${date}`));
  const save = useReviewsStore((s) => s.save);
  return { review, save: (patch: Partial<Review>) => save(type, date, patch) };
}

function Reflection({ review, save, prompts }: { review: Review | undefined; save: (patch: Partial<Review>) => Promise<void>; prompts: { key: 'wentWell' | 'improve' | 'notes'; label: string }[] }) {
  const [values, setValues] = useState(() => ({ wentWell: review?.wentWell ?? '', improve: review?.improve ?? '', notes: review?.notes ?? '' }));
  const saveSoon = useSaveSoon<Review>(save);
  return (
    <div className="space-y-3">
      {prompts.map(({ key, label }) => (
        <Field key={key} label={label}>
          <Textarea
            rows={2}
            value={values[key]}
            onChange={(e) => {
              setValues({ ...values, [key]: e.target.value });
              saveSoon({ [key]: e.target.value || null });
            }}
          />
        </Field>
      ))}
    </div>
  );
}

/** Up to three things, typed or picked from open tasks. A picked task's own checkbox is the truth. */
export function TopThree({ type, date }: { type: ReviewType; date: string }) {
  const { review, save } = useReview(type, date);
  const { tasks, setStatus } = useTasksStore();
  const [text, setText] = useState('');
  const items = parseTopThree(review?.topThree);
  const write = (next: TopItem[]) => void save({ topThree: JSON.stringify(next) });
  const taskOf = (i: TopItem) => tasks.find((t) => t.id === i.taskId);
  const weight = { high: 0, medium: 1, low: 2 };
  const suggestions = tasks
    .filter((t) => t.status !== 'done' && !items.some((i) => i.taskId === t.id))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || weight[a.priority] - weight[b.priority])
    .slice(0, 5);

  return (
    <div className="space-y-2">
      {items.map((item, n) => {
        const task = taskOf(item);
        const done = task ? task.status === 'done' : item.done;
        return (
          <div key={n} className="flex items-center gap-3 rounded-lg bg-background px-3 py-2.5">
            <input
              type="checkbox"
              checked={done}
              onChange={() => (task ? void setStatus(task.id, done ? 'todo' : 'done') : write(items.map((i, x) => (x === n ? { ...i, done: !done } : i))))}
              aria-label={`Done: ${item.text}`}
              className="h-4 w-4 shrink-0 accent-[rgb(var(--color-primary))]"
            />
            <span className={clsx('min-w-0 flex-1 text-sm', done && 'text-muted line-through')}>{task?.title ?? item.text}</span>
            <button onClick={() => write(items.filter((_, x) => x !== n))} aria-label={`Remove ${item.text}`} className="p-1 text-muted hover:text-foreground">
              <X size={14} />
            </button>
          </div>
        );
      })}
      {items.length < 3 && (
        <>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              write([...items, { text: text.trim(), done: false }]);
              setText('');
            }}
          >
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={['The one thing that matters most', 'And second?', 'And third?'][items.length]} aria-label="Priority" />
            <Button type="submit" variant="outline" disabled={!text.trim()}>
              Add
            </Button>
          </form>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((t) => (
                <button
                  key={t.id}
                  onClick={() => write([...items, { text: t.title, done: false, taskId: t.id }])}
                  className="max-w-full truncate rounded-full border border-border px-3 py-1.5 text-xs text-muted hover:border-primary hover:text-foreground"
                >
                  + {t.title}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Unfinished({ until }: { until: string }) {
  const { tasks, updateTask, setStatus } = useTasksStore();
  const today = toLocalDateKey(new Date());
  const late = tasks
    .filter((t) => t.status !== 'done' && t.dueDate && toLocalDateKey(parseLocalDate(t.dueDate)) <= until)
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const move = (list: Task[], dueDate: string | null) => list.forEach((t) => void updateTask(t.id, { dueDate }));
  if (late.length === 0) return <p className="text-sm text-muted">Nothing left over.</p>;
  return (
    <div className="space-y-1.5">
      {late.map((t) => (
        <div key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-background px-3 py-2">
          <input type="checkbox" checked={false} onChange={() => void setStatus(t.id, 'done')} aria-label={`Done: ${t.title}`} className="h-4 w-4 shrink-0 accent-[rgb(var(--color-primary))]" />
          <span className="min-w-[8rem] flex-1 truncate text-sm">
            {t.title} <DueText date={t.dueDate!} className="ml-1 text-xs text-muted" />
          </span>
          <span className="flex">
            <Button size="sm" variant="ghost" onClick={() => move([t], addDaysKey(today, 1))}>
              Tomorrow
            </Button>
            <Button size="sm" variant="ghost" onClick={() => move([t], addDaysKey(mondayOf(today), 7))}>
              Next week
            </Button>
            <Button size="sm" variant="ghost" onClick={() => move([t], null)}>
              No date
            </Button>
          </span>
        </div>
      ))}
      {late.length > 1 && (
        <Button size="sm" variant="outline" onClick={() => move(late, addDaysKey(today, 1))}>
          Move all {late.length} to tomorrow
        </Button>
      )}
    </div>
  );
}

function DayReview({ date, isToday }: { date: string; isToday: boolean }) {
  const { review, save } = useReview('day', date);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Section title="Morning: top three" hint="If only these get done, it was a good day.">
        <TopThree type="day" date={date} />
      </Section>
      <Section title="Evening: look back">
        <Reflection
          review={review}
          save={save}
          prompts={[
            { key: 'wentWell', label: 'What went well?' },
            { key: 'improve', label: 'What would you do differently?' },
          ]}
        />
      </Section>
      {isToday && (
        <div className="lg:col-span-2">
          <Section title="Unfinished tasks" hint="Decide where each one goes, so tomorrow starts clean.">
            <Unfinished until={date} />
          </Section>
        </div>
      )}
    </div>
  );
}

function WeekReview({ monday, isCurrent, onNavigate }: { monday: string; isCurrent: boolean; onNavigate: Go }) {
  const { review, save } = useReview('week', monday);
  const { tasks } = useTasksStore();
  const { goals } = useGoalsStore();
  const { entries } = useMoneyStore();
  const habits = useHabitsStore((s) => s.items);
  const doneByRef = useDailyLogsStore((s) => s.doneByRef);
  const inbox = useInboxStore((s) => s.items);
  const currency = useSettingsStore((s) => s.currency);
  const sunday = addDaysKey(monday, 6);
  const inWeek = (key: string) => key >= monday && key <= sunday;

  const finished = tasks.filter((t) => t.status === 'done' && t.completedAt && inWeek(toLocalDateKey(new Date(t.completedAt))));
  const spentFrom = (from: string) =>
    entries
      .filter((e) => e.type === 'expense')
      .filter((e) => {
        const key = toLocalDateKey(parseLocalDate(e.date));
        return key >= from && key <= addDaysKey(from, 6);
      })
      .reduce((sum, e) => sum + e.amount, 0);
  const spent = spentFrom(monday);
  const habitDays = useMemo(
    () => habits.reduce((sum, h) => sum + [...doneDates(doneByRef, h.id)].filter((d) => d >= monday && d <= addDaysKey(monday, 6)).length, 0),
    [habits, doneByRef, monday]
  );
  const wins = finished.filter((t) => t.linkedGoalId);
  const today = toLocalDateKey(new Date());
  const lastDay = sunday < today ? sunday : today;
  const facts = weekPrompt({
    from: monday,
    to: lastDay,
    finished: finished.map((t) => t.title),
    overdue: tasks.filter((t) => t.status !== 'done' && t.dueDate && toLocalDateKey(parseLocalDate(t.dueDate)) < lastDay).map((t) => t.title),
    goals: goals
      .filter((g) => g.status === 'active')
      .map((g) => ({
        title: g.title,
        progressPct: g.progressPct,
        doneThisWeek: wins.filter((t) => t.linkedGoalId === g.id).length,
        open: tasks.filter((t) => t.linkedGoalId === g.id && t.status !== 'done').length,
      })),
    habits: habits
      .filter((h) => !h.archived)
      .map((h) => ({
        title: h.title,
        done: [...doneDates(doneByRef, h.id)].filter(inWeek).length,
        planned: h.timesPerWeek || h.daysOfWeek.split(',').filter(Boolean).length,
      })),
    spent: formatCurrency(spent, currency),
    spentBefore: formatCurrency(spentFrom(addDaysKey(monday, -7)), currency),
    wentWell: review?.wentWell ?? '',
    improve: review?.improve ?? '',
    notes: review?.notes ?? '',
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[
          [String(finished.length), 'tasks finished'],
          [String(habitDays), 'habits done'],
          [formatCurrency(spent, currency), 'spent'],
        ].map(([value, label], i) => (
          <Card key={label} className="p-4">
            <p className={clsx('truncate text-lg font-semibold', i === 2 && 'private')}>{value}</p>
            <p className="text-xs text-muted">{label}</p>
          </Card>
        ))}
      </div>
      <Section title="1. Look back">
        {finished.length > 0 && (
          <p className="mb-3 text-xs text-muted">
            You finished: {finished.slice(0, 8).map((t) => t.title).join(', ')}
            {finished.length > 8 ? ` and ${finished.length - 8} more` : ''}
          </p>
        )}
        <Reflection
          review={review}
          save={save}
          prompts={[
            { key: 'wentWell', label: 'What moved your goals forward?' },
            { key: 'improve', label: "What didn't, and why?" },
            { key: 'notes', label: 'Anything else worth remembering?' },
          ]}
        />
      </Section>
      {isCurrent && (
        <>
          <Section title="2. Check your goals" hint="Each one needs a next step, or it will wait another week.">
            {goals.every((g) => g.status !== 'active') && <p className="text-sm text-muted">No active goals.</p>}
            <div className="space-y-1">
              {goals
                .filter((g) => g.status === 'active')
                .map((g) => {
                  const open = tasks.filter((t) => t.linkedGoalId === g.id && t.status !== 'done').length;
                  const moved = wins.filter((t) => t.linkedGoalId === g.id).length;
                  return (
                    <button
                      key={g.id}
                      onClick={() => {
                        useUiFocusStore.getState().setGoalFocus(g.id);
                        onNavigate('goals');
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-background"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{g.title}</span>
                        <span className={clsx('text-xs', open === 0 ? 'text-amber-500' : 'text-muted')}>
                          {moved > 0 ? `${moved} done this week, ` : ''}
                          {open === 0 ? 'no next step' : `${open} still open`}
                        </span>
                      </span>
                      <ProgressBar value={g.progressPct} className="!w-20 shrink-0" />
                      <ArrowRight size={14} className="shrink-0 text-muted" />
                    </button>
                  );
                })}
            </div>
          </Section>
          <Section title="3. Clear the leftovers">
            <Unfinished until={sunday} />
            {inbox.length > 0 && (
              <Button size="sm" variant="outline" className="mt-3" onClick={() => onNavigate('inbox')}>
                Sort {inbox.length} inbox {inbox.length === 1 ? 'item' : 'items'} <ArrowRight size={14} />
              </Button>
            )}
          </Section>
          <Section title="4. Next week's top three">
            <TopThree type="week" date={addDaysKey(monday, 7)} />
          </Section>
        </>
      )}
      <Section title={isCurrent ? '5. A second opinion' : 'A second opinion'} hint="The AI looks for patterns, wins and one thing to try. Fill in the rest first for a better answer.">
        {review?.aiSummary && <WeekAnswer text={review.aiSummary} />}
        <AiRequest prompt={facts} label={review?.aiSummary ? 'Ask again' : 'Review my week'} onAnswer={(text) => save({ aiSummary: text.trim() })} />
      </Section>
    </div>
  );
}

function WeekAnswer({ text }: { text: string }) {
  return (
    <div className="private mb-4 select-text space-y-1 rounded-xl bg-background p-4 text-sm leading-relaxed">
      {text
        .split('\n')
        .map((l) => l.replace(/^#+\s*|\*\*/g, '').trim())
        .filter(Boolean)
        .map((l, i) =>
          /^(patterns|wins|one suggestion):?$/i.test(l) ? (
            <h4 key={i} className="pt-2 text-sm font-semibold first:pt-0">
              {l.replace(/:$/, '')}
            </h4>
          ) : (
            <p key={i}>{l.replace(/^[-*]\s+/, '• ')}</p>
          )
        )}
    </div>
  );
}
