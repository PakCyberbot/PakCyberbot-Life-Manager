import { useState } from 'react';
import { showToast, useMilestonesStore, useTasksStore } from '@life-manager/core';
import { breakdownPrompt, readBreakdown, toLocalDateKey, type Goal } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input } from '../components/ui/FormControls';
import { AiRequest } from './AiRequest';

interface Row {
  title: string;
  on: boolean;
}
interface Step extends Row {
  tasks: Row[];
}

/** Suggests milestones and tasks for a goal. Nothing is added until it's ticked and confirmed. */
export function BreakDownDialog({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const milestones = useMilestonesStore((s) => s.byGoalId[goal.id]) ?? [];
  const tasks = useTasksStore((s) => s.tasks).filter((t) => t.linkedGoalId === goal.id);
  const [hint, setHint] = useState('');
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [saving, setSaving] = useState(false);

  const setStep = (at: number, patch: Partial<Step>) => setSteps(steps!.map((s, i) => (i === at ? { ...s, ...patch } : s)));
  // A task needs its milestone; a milestone taken back takes its tasks along.
  const setTask = (at: number, n: number, patch: Partial<Row>) =>
    setStep(at, { ...(patch.on ? { on: true } : {}), tasks: steps![at].tasks.map((t, i) => (i === n ? { ...t, ...patch } : t)) });
  const chosen = (steps ?? []).filter((s) => s.on && s.title.trim());
  const taskCount = chosen.reduce((sum, s) => sum + s.tasks.filter((t) => t.on && t.title.trim()).length, 0);
  const everything = !!steps?.every((s) => s.on && s.tasks.every((t) => t.on));

  const add = async () => {
    setSaving(true);
    const { addMilestone } = useMilestonesStore.getState();
    const { addTask } = useTasksStore.getState();
    for (const step of chosen) {
      await addMilestone(goal.id, step.title.trim());
      const milestone = useMilestonesStore.getState().byGoalId[goal.id].at(-1)!;
      for (const task of step.tasks.filter((t) => t.on && t.title.trim())) await addTask({ title: task.title.trim(), priority: 'medium', linkedGoalId: goal.id, linkedMilestoneId: milestone.id });
    }
    showToast(`Added ${chosen.length} ${chosen.length === 1 ? 'milestone' : 'milestones'} and ${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}.`, { tone: 'success' });
    onClose();
  };

  const box = 'h-4 w-4 shrink-0 accent-[rgb(var(--color-primary))]';
  const text = 'min-w-0 flex-1 rounded bg-transparent px-1 py-1 text-sm outline-none focus:bg-surface focus:ring-1 focus:ring-primary/40';
  return (
    <Dialog open onClose={onClose} title={`Break down “${goal.title}”`} className="max-w-xl" savesAsYouGo={!steps}>
      <div className="space-y-4">
        {steps && (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted">Tick what you want to keep. You can reword anything.</p>
              <Button size="sm" variant="ghost" onClick={() => setSteps(steps.map((s) => ({ ...s, on: !everything, tasks: s.tasks.map((t) => ({ ...t, on: !everything })) })))}>
                {everything ? 'Untick all' : 'Tick all'}
              </Button>
            </div>
            <div className="space-y-2">
              {steps.map((s, i) => (
                <div key={i} className="rounded-lg bg-background px-3 py-2">
                  <div className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      className={box}
                      checked={s.on}
                      aria-label={`Keep ${s.title}`}
                      onChange={(e) => setStep(i, { on: e.target.checked, ...(e.target.checked ? {} : { tasks: s.tasks.map((t) => ({ ...t, on: false })) }) })}
                    />
                    <input className={text} value={s.title} aria-label="Milestone" onChange={(e) => setStep(i, { title: e.target.value })} />
                  </div>
                  {s.tasks.map((t, n) => (
                    <div key={n} className="ml-6 flex items-center gap-2">
                      <input type="checkbox" className={box} checked={t.on} aria-label={`Keep ${t.title}`} onChange={(e) => setTask(i, n, { on: e.target.checked })} />
                      <input className={text} value={t.title} aria-label="Task" onChange={(e) => setTask(i, n, { title: e.target.value })} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <Button className="w-full justify-center" disabled={!chosen.length || saving} onClick={() => void add()}>
              {chosen.length ? `Add ${chosen.length} ${chosen.length === 1 ? 'milestone' : 'milestones'} and ${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}` : 'Tick something to add'}
            </Button>
          </>
        )}
        <div className={steps ? 'space-y-3 border-t border-border pt-4' : 'space-y-3'}>
          <Field label={steps ? 'Not quite right? Say what to change' : 'Anything it should know? (optional)'}>
            <Input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="For example: I have two hours a week and a small budget" />
          </Field>
          <AiRequest
            prompt={breakdownPrompt(goal, milestones, tasks, hint, toLocalDateKey(new Date()))}
            label={steps ? 'Suggest again' : 'Suggest steps'}
            onAnswer={(reply) => {
              const read = readBreakdown(reply);
              if (read) setSteps(read.map((s) => ({ title: s.title, on: false, tasks: s.tasks.map((title) => ({ title, on: false })) })));
              return !!read;
            }}
          />
        </div>
      </div>
    </Dialog>
  );
}
