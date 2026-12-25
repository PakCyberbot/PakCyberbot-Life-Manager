import { useEffect, useMemo, useState } from 'react';
import {
  useGoalsStore,
  useMilestonesStore,
  useTaskSlotLinksStore,
  useTasksStore,
  useTimeTableStore,
  useBooksStore,
  useVideosStore,
  useUiFocusStore,
} from '@life-manager/core';
import { DAY_NAMES, type Goal, type Milestone, type Task, type TaskLinkType, type TaskPriority, type TimeSlot } from '@life-manager/shared';
import { Card, CardContent, CardHeader, CardTitle, Badge, DueText, ProgressBar, EmptyState, Button, Dialog, Field, Input, Select, Textarea } from '@life-manager/ui';
import { CalendarClock, ListTodo, Pencil, Pin, PinOff, Plus, Search, Target, Trash2, X } from 'lucide-react';
import clsx from 'clsx';
import { SectionHeader } from '../../components/SectionHeader';
import { TaskRow } from '../../components/TaskRow';
import type { MobileScreenId } from '../../navigation';
import { useBackHandler } from '../../native/backButtonStack';

// Goals: the list + a per-goal detail view (fields/milestones/tasks are all
// read-only there, same as desktop's original design before it grew editing)
// plus a fully self-contained Quick Tasks section below the list — the one
// part of Goals mobile can genuinely add/edit/delete, gated behind an
// explicit "Edit" toggle (top-right, via SectionHeader's `right` slot) so a
// stray tap on a small phone screen can't misfire into a delete. No
// navigation.ts/App.tsx changes — goal detail is just local state swapping
// out the list within this same screen.
export function GoalsView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { goals, fetchGoals, loaded } = useGoalsStore();
  const {
    tasks,
    fetchTasks,
    loaded: tasksLoaded,
    addTask,
    updateTask,
    removeTask,
    removeTasks,
    pinToAssignedWatchlist,
    unpinFromAssignedWatchlist,
  } = useTasksStore();
  const { byGoalId: milestonesByGoalId, fetchForGoal } = useMilestonesStore();
  const { links: taskSlotLinks, loaded: taskSlotLinksLoaded, fetchLinks: fetchTaskSlotLinks, unlinkTaskFromSlot } = useTaskSlotLinksStore();
  const { tables: ttTables, slots: ttSlots, loaded: ttLoaded, fetchAll: fetchTimeTable } = useTimeTableStore();
  const [selectedGoal, setSelectedGoal] = useState<Goal | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [assignedPickerOpen, setAssignedPickerOpen] = useState(false);
  const [linkingTask, setLinkingTask] = useState<Task | null>(null);

  useEffect(() => {
    if (!loaded) fetchGoals();
    if (!tasksLoaded) fetchTasks();
    if (!taskSlotLinksLoaded) fetchTaskSlotLinks();
    if (!ttLoaded) fetchTimeTable();
  }, [loaded, fetchGoals, tasksLoaded, fetchTasks, taskSlotLinksLoaded, fetchTaskSlotLinks, ttLoaded, fetchTimeTable]);

  // Claims the hardware/gesture back button while a goal's detail view is showing, dismissing it
  // back to the list — otherwise it fell through to Android's default (exit/minimize the app),
  // the same gap that broke back from the PDF reader (see backButtonStack.ts).
  useBackHandler(
    selectedGoal
      ? () => {
          setSelectedGoal(null);
          return true;
        }
      : null
  );

  useEffect(() => {
    for (const g of goals) {
      if (!(g.id in milestonesByGoalId)) fetchForGoal(g.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals]);

  // A Mind Map reference card can ask Goals to open one goal's detail directly.
  const { goalFocus, clearGoalFocus } = useUiFocusStore();
  useEffect(() => {
    if (!goalFocus || !loaded) return;
    const goal = goals.find((g) => g.id === goalFocus);
    if (goal) setSelectedGoal(goal);
    clearGoalFocus();
  }, [goalFocus, loaded, goals, clearGoalFocus]);

  // Includes tasks whose goal no longer exists, which would otherwise show up nowhere.
  const quickTasks = useMemo(
    () => tasks.filter((t) => !t.linkedGoalId || (loaded && !goals.some((g) => g.id === t.linkedGoalId))),
    [tasks, goals, loaded]
  );
  const [showDone, setShowDone] = useState(false);
  const doneQuickTasks = quickTasks.filter((t) => t.status === 'done');
  const visibleQuickTasks = showDone ? quickTasks : quickTasks.filter((t) => t.status !== 'done');
  const assignedWatchlistTasks = useMemo(() => tasks.filter((t) => t.assignedWatchlist === 1), [tasks]);

  if (selectedGoal) {
    const goal = goals.find((g) => g.id === selectedGoal.id) ?? selectedGoal;
    return (
      <GoalDetail
        goal={goal}
        milestones={milestonesByGoalId[goal.id] ?? []}
        tasks={tasks.filter((t) => t.linkedGoalId === goal.id)}
        onBack={() => setSelectedGoal(null)}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <div>
      <SectionHeader
        title="Goals"
        subtitle="Tap a goal to see its tasks"
        onBack={() => onNavigate('more')}
        right={
          <Button size="sm" variant={editMode ? 'primary' : 'outline'} onClick={() => setEditMode((v) => !v)}>
            {editMode ? 'Done' : 'Edit'}
          </Button>
        }
      />
      {goals.length === 0 ? (
        <EmptyState icon={<Target size={24} />} title="No goals yet" description="Set some up on desktop and sync." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {goals.map((g) => (
            <Card key={g.id} onClick={() => setSelectedGoal(g)} className="cursor-pointer active:opacity-80">
              <CardHeader>
                <CardTitle>{g.title}</CardTitle>
                <Badge tone={g.status === 'active' ? 'goals' : g.status === 'completed' ? 'success' : 'default'} className="capitalize">
                  {g.status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2">
                {g.description && <p className="text-sm text-muted">{g.description}</p>}
                <div className="flex items-center justify-between text-xs text-muted">
                  <span className="capitalize">{g.type.replace('-', ' ')}</span>
                  {g.targetDate && <DueText date={g.targetDate} done={g.status !== 'active'} />}
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-muted">Progress</span>
                    <span className="font-medium">{g.progressPct}%</span>
                  </div>
                  <ProgressBar value={g.progressPct} toneClassName="bg-accentGoals" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="mt-6 border-t border-border pt-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <ListTodo size={15} className="text-accentGoals" /> Quick Tasks
          </h2>
          {editMode && (
            <Button size="sm" variant="outline" onClick={() => setTaskDialogOpen(true)}>
              <Plus size={13} /> Add
            </Button>
          )}
        </div>
        {doneQuickTasks.length > 0 && (
          <div className="mb-2 flex items-center justify-between text-xs text-muted">
            <label className="flex items-center gap-2 py-1">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="h-4 w-4 rounded border-border" />
              Show done ({doneQuickTasks.length})
            </label>
            <button onClick={() => removeTasks(doneQuickTasks.map((t) => t.id))} className="py-1 font-medium active:text-foreground">
              Clear completed
            </button>
          </div>
        )}
        {visibleQuickTasks.length === 0 ? (
          <p className="rounded-lg bg-surface px-3 py-2.5 text-xs text-muted">{doneQuickTasks.length ? 'All done.' : 'Nothing unassigned right now.'}</p>
        ) : (
          <div className="space-y-1.5">
            {visibleQuickTasks.map((t) =>
              editMode ? (
                <div key={t.id} className="flex items-center gap-2">
                  <div className="flex-1">
                    <TaskRow task={t} onNavigate={onNavigate} />
                  </div>
                  <button onClick={() => setEditingTask(t)} title="Edit" className="shrink-0 text-muted active:text-foreground">
                    <Pencil size={15} />
                  </button>
                  <button onClick={() => removeTask(t.id)} title="Delete" className="shrink-0 text-muted active:text-red-500">
                    <Trash2 size={15} />
                  </button>
                </div>
              ) : (
                <TaskRow key={t.id} task={t} onNavigate={onNavigate} />
              )
            )}
          </div>
        )}
      </div>

      <div className="mt-6 border-t border-border pt-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Pin size={15} className="text-accentGoals" /> Assigned Tasks
          </h2>
          {editMode && (
            <Button size="sm" variant="outline" onClick={() => setAssignedPickerOpen(true)}>
              <Plus size={13} /> Add
            </Button>
          )}
        </div>
        {assignedWatchlistTasks.length === 0 ? (
          <p className="rounded-lg bg-surface px-3 py-2.5 text-xs text-muted">Nothing pinned yet.</p>
        ) : (
          <div className="space-y-1.5">
            {assignedWatchlistTasks.map((t) => {
              const goal = t.linkedGoalId ? goals.find((g) => g.id === t.linkedGoalId) : undefined;
              const milestone =
                goal && t.linkedMilestoneId ? (milestonesByGoalId[goal.id] ?? []).find((m) => m.id === t.linkedMilestoneId) : undefined;
              const links = taskSlotLinks.filter((l) => l.taskId === t.id);
              return (
                <Card key={t.id} className="p-3">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={t.status === 'done'}
                      onChange={(e) => updateTask(t.id, { status: e.target.checked ? 'done' : 'todo' })}
                      className="h-4 w-4 shrink-0 rounded border-border text-accentGoals"
                    />
                    <div
                      className="min-w-0 flex-1"
                      onClick={goal ? () => setSelectedGoal(goal) : undefined}
                      role={goal ? 'button' : undefined}
                    >
                      <p className={clsx('truncate text-sm font-medium', goal && 'text-accentGoals', t.status === 'done' && 'text-muted line-through')}>
                        {t.title}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {goal ? goal.title : 'Unknown goal'}
                        {milestone ? ` › ${milestone.title}` : ''}
                      </p>
                    </div>
                    {editMode && (
                      <>
                        <button onClick={() => setLinkingTask(t)} title="Link to Time Table" className="shrink-0 text-muted active:text-foreground">
                          <CalendarClock size={15} />
                        </button>
                        <button onClick={() => unpinFromAssignedWatchlist(t.id)} title="Unpin" className="shrink-0 text-muted active:text-foreground">
                          <PinOff size={15} />
                        </button>
                      </>
                    )}
                  </div>
                  {links.length > 0 && (
                    <div className="ml-6 mt-1.5 flex flex-wrap gap-1.5">
                      {links.map((link) => {
                        const slot = ttSlots.find((s) => s.id === link.slotId);
                        if (!slot) return null;
                        const table = ttTables.find((tb) => tb.id === slot.tableId);
                        return (
                          <span key={link.id} className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[11px] text-muted">
                            {DAY_NAMES[slot.dayOfWeek].slice(0, 3)} {slot.startTime} · {slot.label}
                            {table ? ` (${table.name})` : ''}
                            {editMode && (
                              <button onClick={() => unlinkTaskFromSlot(link.id)} title="Remove">
                                <X size={11} />
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <QuickTaskDialog open={taskDialogOpen} onClose={() => setTaskDialogOpen(false)} onCreate={addTask} />
      {editingTask && (
        <QuickTaskDialog open onClose={() => setEditingTask(null)} task={editingTask} onCreate={addTask} onUpdate={updateTask} />
      )}

      <AssignedTaskPickerDialog
        open={assignedPickerOpen}
        onClose={() => setAssignedPickerOpen(false)}
        tasks={tasks.filter((t) => !!t.linkedGoalId && t.assignedWatchlist !== 1)}
        goals={goals}
        milestonesByGoalId={milestonesByGoalId}
        onPick={pinToAssignedWatchlist}
      />

      {linkingTask && (
        <LinkTaskToSlotDialog
          open
          onClose={() => setLinkingTask(null)}
          tables={ttTables}
          slots={ttSlots}
          existingSlotIds={new Set(taskSlotLinks.filter((l) => l.taskId === linkingTask.id).map((l) => l.slotId))}
          onLink={async (slotId) => {
            await useTaskSlotLinksStore.getState().linkTaskToSlot(linkingTask.id, slotId);
          }}
        />
      )}
    </div>
  );
}

function GoalDetail({
  goal,
  milestones,
  tasks,
  onBack,
  onNavigate,
}: {
  goal: Goal;
  milestones: Milestone[];
  tasks: Task[];
  onBack: () => void;
  onNavigate: (s: MobileScreenId) => void;
}) {
  const goalLevelTasks = tasks.filter((t) => !t.linkedMilestoneId);
  const tasksByMilestone = (milestoneId: string) => tasks.filter((t) => t.linkedMilestoneId === milestoneId);

  return (
    <div>
      <SectionHeader title={goal.title} subtitle="Tick things off here — edit the rest on desktop" onBack={onBack} />
      <div className="space-y-4">
        {goal.description && <p className="text-sm text-muted">{goal.description}</p>}
        <div className="flex items-center justify-between text-xs text-muted">
          <span className="capitalize">{goal.category || goal.type.replace('-', ' ')}</span>
          {goal.targetDate && <DueText date={goal.targetDate} done={goal.status !== 'active'} />}
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="text-muted">Progress</span>
            <span className="font-medium">{goal.progressPct}%</span>
          </div>
          <ProgressBar value={goal.progressPct} toneClassName="bg-accentGoals" />
        </div>

        {milestones.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Milestones</p>
            <div className="space-y-2">
              {milestones.map((m) => (
                <div key={m.id} className="rounded-lg bg-background px-3 py-2">
                  <label className="flex items-center gap-2.5 text-sm">
                    <input type="checkbox" checked={!!m.completed} onChange={() => useMilestonesStore.getState().toggleMilestone(goal.id, m.id)} className="h-4 w-4 rounded border-border text-accentGoals" />
                    <span className={m.completed ? 'flex-1 text-muted line-through' : 'flex-1'}>{m.title}</span>
                    {m.dueDate && <DueText date={m.dueDate} done={!!m.completed} className="text-xs text-muted" />}
                  </label>
                  {tasksByMilestone(m.id).length > 0 && (
                    <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                      {tasksByMilestone(m.id).map((t) => (
                        <TaskRow key={t.id} task={t} onNavigate={onNavigate} className="bg-surface" />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="mb-2 text-xs font-medium text-muted">Tasks</p>
          {goalLevelTasks.length === 0 ? (
            <p className="rounded-lg bg-background px-3 py-2.5 text-xs text-muted">No goal-level tasks.</p>
          ) : (
            <div className="space-y-1.5">
              {goalLevelTasks.map((t) => (
                <TaskRow key={t.id} task={t} onNavigate={onNavigate} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type LinkMode = 'none' | 'url' | 'book' | 'video';

/** A trimmed mobile version of desktop's TaskDialog — quick tasks only, so no goal/milestone
 * assignment here, and no file/folder link mode (no mobile file-linking model, no native picker). */
function QuickTaskDialog({
  open,
  onClose,
  task,
  onCreate,
  onUpdate,
}: {
  open: boolean;
  onClose: () => void;
  task?: Task;
  onCreate: ReturnType<typeof useTasksStore.getState>['addTask'];
  onUpdate?: ReturnType<typeof useTasksStore.getState>['updateTask'];
}) {
  const { books, fetchBooks, loaded: booksLoaded } = useBooksStore();
  const { videos, fetchVideos, loaded: videosLoaded } = useVideosStore();
  const isEditing = !!task;

  const linkModeFor = (t?: Task): LinkMode => (t?.linkType === 'url' || t?.linkType === 'book' || t?.linkType === 'video' ? t.linkType : 'none');

  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'medium');
  const [linkMode, setLinkMode] = useState<LinkMode>(linkModeFor(task));
  const [url, setUrl] = useState(task?.linkType === 'url' ? (task.linkPath ?? '') : '');
  const [selectedBookId, setSelectedBookId] = useState(task?.linkType === 'book' ? (task.linkTargetId ?? '') : '');
  const [selectedVideoId, setSelectedVideoId] = useState(task?.linkType === 'video' ? (task.linkTargetId ?? '') : '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!booksLoaded) fetchBooks();
    if (!videosLoaded) fetchVideos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (linkMode === 'book' && !selectedBookId && books.length > 0) setSelectedBookId(books[0].id);
    if (linkMode === 'video' && !selectedVideoId && videos.length > 0) setSelectedVideoId(videos[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkMode, books, videos]);

  // Same "optional title when linked to a Library book/video" relaxation as desktop's TaskDialog —
  // there's a real name to fall back on there ("Book - <title>"/"YouTube - <title>").
  const canSubmitWithoutTitle = (linkMode === 'book' && !!selectedBookId) || (linkMode === 'video' && !!selectedVideoId);

  const submit = async () => {
    if (!title.trim() && !canSubmitWithoutTitle) return;
    setSubmitting(true);

    let linkType: TaskLinkType | null = null;
    let linkPath: string | null = null;
    let linkTargetId: string | null = null;
    let defaultTitle: string | null = null;

    if (linkMode === 'url' && url.trim()) {
      linkType = 'url';
      linkPath = url.trim();
    } else if (linkMode === 'book' && selectedBookId) {
      linkType = 'book';
      linkTargetId = selectedBookId;
      const book = books.find((b) => b.id === selectedBookId);
      if (book) defaultTitle = `Book - ${book.title}`;
    } else if (linkMode === 'video' && selectedVideoId) {
      linkType = 'video';
      linkTargetId = selectedVideoId;
      const video = videos.find((v) => v.id === selectedVideoId);
      if (video) defaultTitle = `YouTube - ${video.title}`;
    }

    const payload = {
      title: title.trim() || defaultTitle || 'Untitled task',
      notes: notes.trim() || null,
      dueDate: dueDate || null,
      priority,
      linkType,
      linkPath,
      linkTargetId,
    };

    if (isEditing && task && onUpdate) {
      await onUpdate(task.id, payload);
    } else {
      await onCreate(payload);
    }
    setSubmitting(false);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={isEditing ? 'Edit quick task' : 'New quick task'}>
      <div className="space-y-3">
        <Field label={canSubmitWithoutTitle ? 'Title (optional)' : 'Title'}>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={canSubmitWithoutTitle ? 'Defaults to the linked item’s name if left blank' : 'e.g. Call the bank'}
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due date (optional)">
            <Input type="date" value={dueDate ?? ''} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </Select>
          </Field>
        </div>
        <Field label="Notes (optional)">
          <Textarea value={notes ?? ''} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label="Link (optional)">
          <Select value={linkMode} onChange={(e) => setLinkMode(e.target.value as LinkMode)}>
            <option value="none">None</option>
            <option value="url">Web URL</option>
            <option value="book">Book from Library</option>
            <option value="video">Video from Library</option>
          </Select>
        </Field>
        {linkMode === 'url' && <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />}
        {linkMode === 'book' &&
          (books.length === 0 ? (
            <p className="text-xs text-muted">No books in Library yet.</p>
          ) : (
            <Select value={selectedBookId} onChange={(e) => setSelectedBookId(e.target.value)}>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </Select>
          ))}
        {linkMode === 'video' &&
          (videos.length === 0 ? (
            <p className="text-xs text-muted">No videos in Library yet.</p>
          ) : (
            <Select value={selectedVideoId} onChange={(e) => setSelectedVideoId(e.target.value)}>
              {videos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}
                </option>
              ))}
            </Select>
          ))}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={(!title.trim() && !canSubmitWithoutTitle) || submitting}>
            {submitting ? 'Saving…' : isEditing ? 'Save changes' : 'Add task'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Mobile's version of desktop's Assigned Tasks picker — a search box over every task that
 * already belongs to a goal or milestone and isn't already pinned. */
function AssignedTaskPickerDialog({
  open,
  onClose,
  tasks,
  goals,
  milestonesByGoalId,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  tasks: Task[];
  goals: Goal[];
  milestonesByGoalId: Record<string, Milestone[]>;
  onPick: (taskId: string) => Promise<void>;
}) {
  const [query, setQuery] = useState('');

  const labelFor = (t: Task) => {
    const goalTitle = goals.find((g) => g.id === t.linkedGoalId)?.title ?? 'Unknown goal';
    if (!t.linkedMilestoneId || !t.linkedGoalId) return goalTitle;
    const milestoneTitle = (milestonesByGoalId[t.linkedGoalId] ?? []).find((m) => m.id === t.linkedMilestoneId)?.title;
    return milestoneTitle ? `${goalTitle} › ${milestoneTitle}` : goalTitle;
  };

  const q = query.trim().toLowerCase();
  const results = q ? tasks.filter((t) => t.title.toLowerCase().includes(q) || labelFor(t).toLowerCase().includes(q)) : tasks;

  const pick = async (taskId: string) => {
    await onPick(taskId);
    setQuery('');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="Pin a task" savesAsYouGo>
      <div className="space-y-3">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks…" className="pl-8" autoFocus />
        </div>
        <div className="max-h-80 space-y-1.5 overflow-y-auto">
          {tasks.length === 0 ? (
            <p className="text-xs text-muted">Every goal/milestone task is already pinned.</p>
          ) : results.length === 0 ? (
            <p className="text-xs text-muted">No matches.</p>
          ) : (
            results.map((t) => (
              <button
                key={t.id}
                onClick={() => pick(t.id)}
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-background px-3 py-2 text-left text-sm active:bg-border"
              >
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <span className="shrink-0 text-xs text-muted">{labelFor(t)}</span>
              </button>
            ))
          )}
        </div>
        <div className="flex justify-end pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Mobile's version of desktop's Link-to-slot dialog — routine, then day, then slot. */
function LinkTaskToSlotDialog({
  open,
  onClose,
  tables,
  slots,
  existingSlotIds,
  onLink,
}: {
  open: boolean;
  onClose: () => void;
  tables: { id: string; name: string }[];
  slots: TimeSlot[];
  existingSlotIds: Set<string>;
  onLink: (slotId: string) => Promise<void>;
}) {
  const [tableId, setTableId] = useState(tables[0]?.id ?? '');
  const [dayOfWeek, setDayOfWeek] = useState(() => new Date().getDay());

  const daySlots = slots.filter((s) => s.tableId === tableId && s.dayOfWeek === dayOfWeek).sort((a, b) => a.startTime.localeCompare(b.startTime));

  const link = async (slotId: string) => {
    await onLink(slotId);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="Link to a Time Table slot" savesAsYouGo>
      <div className="space-y-3">
        <Field label="Routine">
          <Select value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {tables.map((tb) => (
              <option key={tb.id} value={tb.id}>
                {tb.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day">
          <Select value={dayOfWeek} onChange={(e) => setDayOfWeek(Number(e.target.value))}>
            {DAY_NAMES.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="max-h-72 space-y-1.5 overflow-y-auto">
          {daySlots.length === 0 ? (
            <p className="text-xs text-muted">No slots on this day for this routine.</p>
          ) : (
            daySlots.map((slot) => {
              const already = existingSlotIds.has(slot.id);
              return (
                <button
                  key={slot.id}
                  disabled={already}
                  onClick={() => link(slot.id)}
                  className={clsx(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm',
                    already ? 'bg-background text-muted' : 'bg-background active:bg-border'
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{slot.label}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {slot.startTime}–{slot.endTime}
                    {already ? ' · linked' : ''}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className="flex justify-end pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
