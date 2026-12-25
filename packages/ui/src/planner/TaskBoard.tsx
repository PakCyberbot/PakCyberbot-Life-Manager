import { type ReactNode, useState } from 'react';
import clsx from 'clsx';
import { showToast, useGoalsStore, useTasksStore } from '@life-manager/core';
import { addDaysKey, formatDate, parseLocalDate, toLocalDateKey, type Task, type TaskStatus } from '@life-manager/shared';
import { Badge } from '../components/ui/Badge';
import { DueText } from '../components/ui/DueText';
import { Select } from '../components/ui/FormControls';

const COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: 'todo', label: 'To do' },
  { id: 'in-progress', label: 'Doing' },
  { id: 'done', label: 'Done' },
];
const QUADRANTS = [
  { id: 'do', label: 'Do now', hint: 'Important and urgent', important: true, urgent: true },
  { id: 'plan', label: 'Plan it', hint: 'Important, not urgent', important: true, urgent: false },
  { id: 'quick', label: 'Get it out of the way', hint: 'Urgent, not important', important: false, urgent: true },
  { id: 'drop', label: 'Later, or never', hint: 'Neither', important: false, urgent: false },
] as const;

/** Due within three days, or late. */
const SOON = 3;
const PRIORITY_TONE = { high: 'danger', medium: 'warning', low: 'default' } as const;

/** Every task across goals, by status or by urgent and important. Cards drag; the menu on each does
 * the same without a mouse. */
export function TaskBoard({ view, onOpenGoal, onEditTask }: { view: 'board' | 'matrix'; onOpenGoal: (goalId: string) => void; onEditTask: (task: Task) => void }) {
  const { tasks, setStatus, updateTask } = useTasksStore();
  const goals = useGoalsStore((s) => s.goals);
  const [goalId, setGoalId] = useState('all');
  const [over, setOver] = useState<string | null>(null);
  const today = toLocalDateKey(new Date());

  const urgent = (t: Task) => !!t.dueDate && toLocalDateKey(parseLocalDate(t.dueDate)) <= addDaysKey(today, SOON);
  const order = (a: Task, b: Task) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
  const shown = tasks.filter((t) => goalId === 'all' || (goalId === 'none' ? !t.linkedGoalId : t.linkedGoalId === goalId));

  const moveToQuadrant = (task: Task, q: (typeof QUADRANTS)[number]) => {
    const patch: Partial<Task> = {};
    if (q.important !== (task.priority === 'high')) patch.priority = q.important ? 'high' : 'medium';
    if (q.urgent !== urgent(task)) {
      patch.dueDate = q.urgent ? today : addDaysKey(today, 7);
      showToast(`“${task.title}” is now due ${q.urgent ? 'today' : formatDate(patch.dueDate)}.`);
    }
    if (Object.keys(patch).length > 0) void updateTask(task.id, patch);
  };

  const zones =
    view === 'board'
      ? COLUMNS.map((c) => {
          const all = shown.filter((t) => t.status === c.id);
          const list = c.id === 'done' ? all.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')).slice(0, 20) : all.sort(order);
          return { id: c.id as string, label: c.label, hint: '', total: all.length, list, drop: (t: Task) => void setStatus(t.id, c.id) };
        })
      : QUADRANTS.map((q) => {
          const list = shown.filter((t) => t.status !== 'done' && (t.priority === 'high') === q.important && urgent(t) === q.urgent).sort(order);
          return { id: q.id as string, label: q.label, hint: q.hint, total: list.length, list, drop: (t: Task) => moveToQuadrant(t, q) };
        });

  const card = (t: Task, zone: string): ReactNode => {
    const goal = goals.find((g) => g.id === t.linkedGoalId);
    return (
      <div
        key={t.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/task-id', t.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        className="cursor-grab rounded-xl border border-border bg-surface p-3 active:cursor-grabbing"
      >
        <button onClick={() => (goal ? onOpenGoal(goal.id) : onEditTask(t))} className={clsx('block w-full break-words text-left text-sm font-medium hover:text-primary', t.status === 'done' && 'text-muted line-through')}>
          {t.title}
        </button>
        {goal && <p className="mt-0.5 truncate text-xs text-muted">{goal.title}</p>}
        <div className="mt-2 flex items-center gap-2">
          <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
          {t.dueDate && <DueText date={t.dueDate} done={t.status === 'done'} className="truncate text-xs text-muted" />}
          <div className={clsx('ml-auto shrink-0', view === 'board' ? 'w-24' : 'w-44')}>
            <Select
              value={zone}
              aria-label={`Move ${t.title}`}
              onChange={(e) => zones.find((z) => z.id === e.target.value)?.drop(t)}
              className="h-7 !py-1 !text-xs"
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="w-52">
        <Select value={goalId} onChange={(e) => setGoalId(e.target.value)} aria-label="Goal" className="h-8 !py-1 !text-xs">
          <option value="all">All tasks</option>
          <option value="none">Quick tasks</option>
          {goals
            .filter((g) => tasks.some((t) => t.linkedGoalId === g.id))
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
        </Select>
      </div>
      <div className={clsx('grid items-stretch gap-4', view === 'board' ? 'grid-cols-3' : 'grid-cols-2')}>
        {zones.map((z) => (
          <section
            key={z.id}
            aria-label={z.label}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('text/task-id')) return;
              e.preventDefault();
              setOver(z.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const task = tasks.find((t) => t.id === e.dataTransfer.getData('text/task-id'));
              if (task && !z.list.includes(task)) z.drop(task);
            }}
            className={clsx('min-h-[12rem] rounded-2xl border p-3 transition-colors', over === z.id ? 'border-primary bg-primary/5' : 'border-border bg-background/40')}
          >
            <h3 className="mb-3 flex items-baseline gap-2 px-1 text-sm font-semibold">
              {z.label} <span className="text-xs font-normal text-muted">{z.hint || z.total}</span>
            </h3>
            <div className={clsx('grid gap-2', view === 'matrix' && '2xl:grid-cols-2')}>{z.list.map((t) => card(t, z.id))}</div>
            {z.total > z.list.length && <p className="mt-2 px-1 text-xs text-muted">and {z.total - z.list.length} older</p>}
          </section>
        ))}
      </div>
    </div>
  );
}
