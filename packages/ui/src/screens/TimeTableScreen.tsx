import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, Check, Clock, Copy, LayoutList, Pencil, Plus, Repeat2, Sunrise, Sunset, Trash2, Watch, CalendarClock } from 'lucide-react';
import { useTaskSlotLinksStore, useTasksStore, useSettingsStore, useTimeTableStore, useUiFocusStore } from '@life-manager/core';
import {
  addDaysKey,
  autoTableOn,
  DAY_MINUTES,
  DAY_NAMES,
  DEFAULT_TIME_TABLE_ID,
  formatDate,
  formatMinutes,
  fromMinutesOfDay,
  minutesBetween,
  slotsOverlapping,
  toLocalDateKey,
  toMinutesOfDay,
  type TimeSlot,
  type TimeTable,
  type ToggleableSectionId,
} from '@life-manager/shared';
import { AreaField, Page } from '../planner/bits';
import { TimeGrid } from '../components/calendar/TimeGrid';
import { useRemembered } from '../lib/useRemembered';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Textarea } from '../components/ui/FormControls';
import { ProgressBar } from '../components/ui/ProgressBar';
import { EmptyState } from '../components/ui/EmptyState';
import { TimeTableClock } from '../components/timetable/ClockView';
import { LiveRotatingClock } from '../components/timetable/LiveRotatingClock';
import clsx from 'clsx';

const SLOT_COLORS: { value: string; className: string }[] = [
  { value: 'blue', className: 'bg-accentTimeTable' },
  { value: 'violet', className: 'bg-accentGoals' },
  { value: 'amber', className: 'bg-accentTasks' },
  { value: 'emerald', className: 'bg-emerald-500' },
  { value: 'rose', className: 'bg-accentLibrary' },
];

function colorClass(color: string) {
  return SLOT_COLORS.find((c) => c.value === color)?.className ?? 'bg-accentTimeTable';
}

type View = 'list' | 'clock' | 'week';

/** Both apps use this one; the phone passes onBack and has no week grid. */
export function TimeTableScreen({ onNavigate, onBack }: { onNavigate: (s: ToggleableSectionId) => void; onBack?: () => void }) {
  const {
    tables,
    activeTableId,
    schedules,
    slots,
    fetchAll,
    setActiveTable,
    setTableDates,
    createTable,
    renameTable,
    removeTable,
    updateSchedule,
    applyScheduleToDays,
    addSlot,
    updateSlot,
    removeSlot,
    cloneSlotToDays,
    loaded,
  } = useTimeTableStore();
  const { clockStyle, clockTimeFormat, loaded: settingsLoaded, load: loadSettings } = useSettingsStore();
  const { tasks, loaded: tasksLoaded, fetchTasks } = useTasksStore();
  const { links: taskSlotLinks, loaded: taskSlotLinksLoaded, fetchLinks: fetchTaskSlotLinks } = useTaskSlotLinksStore();

  useEffect(() => {
    if (!tasksLoaded) fetchTasks();
    if (!taskSlotLinksLoaded) fetchTaskSlotLinks();
  }, [tasksLoaded, fetchTasks, taskSlotLinksLoaded, fetchTaskSlotLinks]);
  const [dayOfWeek, setDayOfWeek] = useState(() => new Date().getDay());
  const [view, setView] = useRemembered<View>('timetable-view', 'clock', onBack ? ['list', 'clock'] : ['list', 'clock', 'week']);
  const [applyDialogOpen, setApplyDialogOpen] = useState(false);
  /** The new-slot form, with the day and time it was opened for. */
  const [newSlot, setNewSlot] = useState<{ day: number; startTime: string; endTime: string } | null>(null);
  const [editingSlot, setEditingSlot] = useState<TimeSlot | null>(null);
  const [cloningSlot, setCloningSlot] = useState<TimeSlot | null>(null);
  const [tablesDialogOpen, setTablesDialogOpen] = useState(false);

  useEffect(() => {
    if (!loaded) fetchAll();
    if (!settingsLoaded) loadSettings();
  }, [loaded, fetchAll, settingsLoaded, loadSettings]);

  const schedule = schedules.find((s) => s.dayOfWeek === dayOfWeek && s.tableId === activeTableId);
  const daySlots = useMemo(
    () => slots.filter((s) => s.dayOfWeek === dayOfWeek && s.tableId === activeTableId).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [slots, dayOfWeek, activeTableId]
  );
  const activeTable = tables.find((t) => t.id === activeTableId);
  const tableSlots = useMemo(() => slots.filter((s) => s.tableId === activeTableId), [slots, activeTableId]);
  const overlaps = useMemo(() => new Map(tableSlots.map((s) => [s.id, slotsOverlapping(s, tableSlots)])), [tableSlots]);
  const overlapText = (id: string) => {
    const others = overlaps.get(id) ?? [];
    return others.length ? `Overlaps ${others.map((o) => o.label).join(', ')}` : undefined;
  };
  const autoTable = autoTableOn(tables, toLocalDateKey(new Date()));
  // A new slot starts where the day's last one ends, which is usually the next thing to fill in.
  const addSlotToday = () => {
    const last = daySlots[daySlots.length - 1];
    const start = last && last.endTime > last.startTime ? toMinutesOfDay(last.endTime) : 9 * 60;
    setNewSlot({ day: dayOfWeek, startTime: fromMinutesOfDay(start), endTime: fromMinutesOfDay(start + 60) });
  };

  // Feeds both clock views' hover/tap-to-reveal-linked-tasks popover (see ClockView.tsx /
  // LiveRotatingClock.tsx) — the same linking data the List view already renders as chips, just
  // keyed by slot id instead of iterated per slot inline.
  const linkedTasksBySlotId = useMemo(() => {
    const map: Record<string, { id: string; title: string; status: string }[]> = {};
    for (const link of taskSlotLinks) {
      const task = tasks.find((t) => t.id === link.taskId);
      if (!task) continue;
      (map[link.slotId] ??= []).push({ id: task.id, title: task.title, status: task.status });
    }
    return map;
  }, [taskSlotLinks, tasks]);

  const jumpToTask = (task: { id: string }) => {
    const full = tasks.find((t) => t.id === task.id);
    if (!full?.linkedGoalId) return;
    useUiFocusStore.getState().setGoalFocus(full.linkedGoalId);
    onNavigate('goals');
  };

  const awakeMinutes = schedule ? minutesBetween(schedule.wakeTime, schedule.sleepTime) : 0;
  const scheduledMinutes = daySlots.reduce((sum, s) => sum + minutesBetween(s.startTime, s.endTime), 0);
  const pct = awakeMinutes > 0 ? Math.min(100, Math.round((scheduledMinutes / awakeMinutes) * 100)) : 0;

  return (
    <Page
      title="Time Table"
      subtitle="Your weekly routine. It repeats every week, unlike the Calendar's dated events."
      onBack={onBack}
      action={
        <Button variant="outline" size="sm" onClick={() => setTablesDialogOpen(true)}>
          <Repeat2 size={14} /> {activeTable?.name ?? 'Normal routine'}
        </Button>
      }
    >
      {autoTable && autoTable.id === activeTableId && (
        <p className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
          <CalendarRange size={14} className="shrink-0 text-primary" /> {autoTable.name} is on until {formatDate(autoTable.autoTo!)}, then your usual routine comes back.
        </p>
      )}

      <div className={clsx('flex gap-1.5', onBack ? 'justify-between' : 'flex-wrap', view === 'week' && 'hidden')}>
        {DAY_NAMES.map((name, i) => (
          <button
            key={name}
            onClick={() => setDayOfWeek(i)}
            className={clsx(
              'rounded-lg text-sm font-medium transition-colors',
              onBack ? 'h-10 flex-1' : 'px-3 py-1.5',
              i === dayOfWeek ? 'bg-primary text-onPrimary shadow-sm' : 'bg-surface text-muted hover:text-foreground'
            )}
          >
            {name.slice(0, onBack ? 2 : 3)}
          </button>
        ))}
      </div>

      {schedule && view !== 'week' && (
        <Card>
          <CardHeader>
            <CardTitle>Wake & sleep — {DAY_NAMES[dayOfWeek]}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
              <Field label="Wake up">
                <div className="flex items-center gap-2">
                  <Sunrise size={16} className="shrink-0 text-accentTasks" />
                  <Input
                    type="time"
                    value={schedule.wakeTime}
                    onChange={(e) => updateSchedule(dayOfWeek, { wakeTime: e.target.value })}
                  />
                </div>
              </Field>
              <Field label="Sleep">
                <div className="flex items-center gap-2">
                  <Sunset size={16} className="shrink-0 text-accentGoals" />
                  <Input
                    type="time"
                    value={schedule.sleepTime}
                    onChange={(e) => updateSchedule(dayOfWeek, { sleepTime: e.target.value })}
                  />
                </div>
              </Field>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-1.5 text-muted">
                  <Clock size={14} /> {formatMinutes(scheduledMinutes)} scheduled of {formatMinutes(awakeMinutes)} awake
                </span>
                <span className="text-muted">{pct}%</span>
              </div>
              <ProgressBar value={pct} toneClassName={pct >= 100 ? 'bg-red-500' : 'bg-primary'} />
            </div>

            <Button variant="ghost" size="sm" onClick={() => setApplyDialogOpen(true)}>
              Apply this to other days…
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{view === 'week' ? 'The whole week' : onBack ? DAY_NAMES[dayOfWeek] : `Schedule — ${DAY_NAMES[dayOfWeek]}`}</CardTitle>
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
              <button
                onClick={() => setView('list')}
                title="List view"
                className={clsx(
                  'flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  view === 'list' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
                )}
              >
                <LayoutList size={13} /> List
              </button>
              <button
                onClick={() => setView('clock')}
                title="Clock view"
                className={clsx(
                  'flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  view === 'clock' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
                )}
              >
                <Watch size={13} /> Clock
              </button>
              {!onBack && (
                <button
                  onClick={() => setView('week')}
                  title="Week view: drag slots to move them"
                  className={clsx(
                    'flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    view === 'week' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
                  )}
                >
                  <CalendarRange size={13} /> Week
                </button>
              )}
            </div>
            <Button size="sm" onClick={() => addSlotToday()}>
              <Plus size={14} /> {onBack ? 'Add' : 'Add slot'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {view === 'week' ? (
            <TimeGrid
              columns={DAY_NAMES.map((name, i) => ({ key: name, label: name.slice(0, 3), isToday: i === new Date().getDay() }))}
              items={tableSlots.map((s) => ({
                id: s.id,
                start: s.dayOfWeek * DAY_MINUTES + toMinutesOfDay(s.startTime),
                length: (toMinutesOfDay(s.endTime) - toMinutesOfDay(s.startTime) + DAY_MINUTES) % DAY_MINUTES || DAY_MINUTES,
                title: s.label,
                color: s.color,
                movable: true,
                warning: overlapText(s.id),
              }))}
              onOpen={(id) => setEditingSlot(tableSlots.find((s) => s.id === id) ?? null)}
              onChange={(id, start, length) =>
                void updateSlot(id, {
                  dayOfWeek: Math.floor(start / DAY_MINUTES),
                  startTime: fromMinutesOfDay(start),
                  endTime: fromMinutesOfDay(start + Math.min(length, DAY_MINUTES)),
                })
              }
              onCreate={(start) =>
                setNewSlot({ day: Math.floor(start / DAY_MINUTES), startTime: fromMinutesOfDay(start), endTime: fromMinutesOfDay(start + 60) })
              }
            />
          ) : daySlots.length === 0 ? (
            <EmptyState
              icon={<Clock size={24} />}
              title="Nothing scheduled"
              description="Add a time slot for what you want to do during your awake hours."
              action={
                <Button size="sm" onClick={() => addSlotToday()}>
                  <Plus size={14} /> Add slot
                </Button>
              }
            />
          ) : view === 'clock' ? (
            clockStyle === 'liveRotating' ? (
              <LiveRotatingClock
                schedule={schedule}
                slots={daySlots}
                timeFormat={clockTimeFormat}
                linkedTasksBySlotId={linkedTasksBySlotId}
                onTaskClick={jumpToTask}
              />
            ) : (
              <TimeTableClock schedule={schedule} slots={daySlots} linkedTasksBySlotId={linkedTasksBySlotId} onTaskClick={jumpToTask} />
            )
          ) : (
            <div className="space-y-1.5">
              {daySlots.map((slot) => {
                const linkedTasks = taskSlotLinks
                  .filter((l) => l.slotId === slot.id)
                  .map((l) => tasks.find((t) => t.id === l.taskId))
                  .filter((t): t is NonNullable<typeof t> => !!t);
                return (
                  <div key={slot.id} className="rounded-lg bg-background px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className={clsx('h-2.5 w-2.5 shrink-0 rounded-full', colorClass(slot.color))} />
                      <span className={clsx('shrink-0 text-xs text-muted', onBack ? 'w-[4.75rem]' : 'w-28')}>
                        {slot.startTime}–{slot.endTime}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{slot.label}</p>
                        {slot.notes && <p className="truncate text-xs text-muted">{slot.notes}</p>}
                        {overlapText(slot.id) && (
                          <p className="flex items-center gap-1 truncate text-xs text-amber-600 dark:text-amber-400">
                            <AlertTriangle size={11} className="shrink-0" /> {overlapText(slot.id)}
                          </p>
                        )}
                      </div>
                      <button onClick={() => setCloningSlot(slot)} title="Clone to other days" className={clsx('shrink-0 text-muted hover:text-foreground', onBack && '-m-1.5 p-1.5')}>
                        <Copy size={13} />
                      </button>
                      <button onClick={() => setEditingSlot(slot)} title="Edit" className={clsx('shrink-0 text-muted hover:text-foreground', onBack && '-m-1.5 p-1.5')}>
                        <Pencil size={13} />
                      </button>
                      <button aria-label="Delete" title="Delete" onClick={() => removeSlot(slot.id)} className={clsx('shrink-0 text-muted hover:text-red-500', onBack && '-m-1.5 p-1.5')}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                    {linkedTasks.length > 0 && (
                      <div className="ml-[3.25rem] mt-1.5 flex flex-wrap gap-1.5">
                        {linkedTasks.map((t) => (
                          <button
                            key={t.id}
                            onClick={() => {
                              if (!t.linkedGoalId) return;
                              useUiFocusStore.getState().setGoalFocus(t.linkedGoalId);
                              onNavigate('goals');
                            }}
                            title="Open this task's goal"
                            className={clsx(
                              'rounded-full bg-surface px-2 py-0.5 text-[11px] hover:text-accentGoals hover:underline',
                              t.status === 'done' ? 'text-muted line-through' : 'text-foreground'
                            )}
                          >
                            {t.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {schedule && (
        <ApplyToDaysDialog
          open={applyDialogOpen}
          onClose={() => setApplyDialogOpen(false)}
          currentDay={dayOfWeek}
          wakeTime={schedule.wakeTime}
          sleepTime={schedule.sleepTime}
          onApply={(days) => applyScheduleToDays(days, schedule.wakeTime, schedule.sleepTime)}
        />
      )}
      {newSlot && (
        <SlotDialog
          start={newSlot}
          tableSlots={tableSlots}
          onClose={() => setNewSlot(null)}
          onSave={(v) => void addSlot(newSlot.day, v.startTime, v.endTime, v.label, v.notes, v.color, v.areaId)}
        />
      )}
      {editingSlot && (
        <SlotDialog
          slot={editingSlot}
          start={{ day: editingSlot.dayOfWeek, startTime: editingSlot.startTime, endTime: editingSlot.endTime }}
          tableSlots={tableSlots}
          onClose={() => setEditingSlot(null)}
          onSave={(v) => void updateSlot(editingSlot.id, v)}
          onRemove={() => void removeSlot(editingSlot.id)}
        />
      )}
      {cloningSlot && (
        <CloneSlotDialog
          open
          onClose={() => setCloningSlot(null)}
          currentDay={dayOfWeek}
          slotLabel={cloningSlot.label}
          onClone={(days) => cloneSlotToDays(cloningSlot.id, days)}
        />
      )}
      <TimeTablesDialog
        open={tablesDialogOpen}
        onClose={() => setTablesDialogOpen(false)}
        tables={tables}
        activeTableId={activeTableId}
        onSelect={setActiveTable}
        onCreate={createTable}
        onRename={renameTable}
        onRemove={removeTable}
        onDates={setTableDates}
      />
    </Page>
  );
}

function TimeTablesDialog({
  open,
  onClose,
  tables,
  activeTableId,
  onSelect,
  onCreate,
  onRename,
  onRemove,
  onDates,
}: {
  open: boolean;
  onClose: () => void;
  tables: TimeTable[];
  activeTableId: string;
  onSelect: (id: string) => void;
  onCreate: (name: string) => Promise<TimeTable>;
  onRename: (id: string, name: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onDates: (id: string, dates: { from: string; to: string } | null) => Promise<void>;
}) {
  const [datesFor, setDatesFor] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const startCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    const table = await onCreate(name);
    setNewName('');
    onSelect(table.id);
  };

  return (
    <Dialog open={open} onClose={onClose} title="Time tables" savesAsYouGo>
      <div className="space-y-3">
        <p className="text-xs text-muted">
          Keep a separate routine for Normal, Holiday, Leave, Resting — whatever you need — and switch between them any time.
        </p>
        <div className="space-y-1.5">
          {tables.map((t) => (
            <div key={t.id} className={clsx('rounded-lg px-3 py-2', t.id === activeTableId ? 'bg-primary/10' : 'bg-background')}>
            <div className="flex items-center gap-2">
              {renamingId === t.id ? (
                <>
                  <Input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && renameValue.trim()) {
                        onRename(t.id, renameValue.trim());
                        setRenamingId(null);
                      }
                    }}
                    className="h-8 flex-1 text-sm"
                  />
                  <button aria-label="Save" title="Save"
                    onClick={() => {
                      if (renameValue.trim()) onRename(t.id, renameValue.trim());
                      setRenamingId(null);
                    }}
                    className="shrink-0 text-muted hover:text-foreground"
                  >
                    <Check size={14} />
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => onSelect(t.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                    {t.id === activeTableId && <Check size={14} className="shrink-0 text-primary" />}
                    <span className="min-w-0">
                      <span className={clsx('block truncate text-sm', t.id === activeTableId ? 'font-medium' : 'text-muted')}>{t.name}</span>
                      {t.autoFrom && t.autoTo && (
                        <span className="block text-xs text-muted">
                          {t.autoTo < toLocalDateKey(new Date()) ? 'Was on' : 'By itself'} {formatDate(t.autoFrom)} – {formatDate(t.autoTo)}
                        </span>
                      )}
                    </span>
                  </button>
                  {t.id !== DEFAULT_TIME_TABLE_ID && (
                    <button
                      onClick={() => setDatesFor(datesFor === t.id ? null : t.id)}
                      title="Switch on by itself between two dates"
                      aria-expanded={datesFor === t.id}
                      className={clsx('shrink-0 hover:text-foreground', t.autoFrom ? 'text-primary' : 'text-muted')}
                    >
                      <CalendarClock size={14} />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setRenamingId(t.id);
                      setRenameValue(t.name);
                    }}
                    title="Rename"
                    className="shrink-0 text-muted hover:text-foreground"
                  >
                    <Pencil size={13} />
                  </button>
                  {t.id !== DEFAULT_TIME_TABLE_ID && (
                    <button onClick={() => onRemove(t.id)} title="Delete" className="shrink-0 text-muted hover:text-red-500">
                      <Trash2 size={13} />
                    </button>
                  )}
                </>
              )}
            </div>
            {datesFor === t.id && <TableDates table={t} onSave={(dates) => onDates(t.id, dates).then(() => setDatesFor(null))} />}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 pt-1">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && startCreate()}
            placeholder="e.g. Holiday, Leave, Resting…"
            className="h-9 flex-1 text-sm"
          />
          <Button size="sm" onClick={startCreate} disabled={!newName.trim()}>
            <Plus size={14} /> Add
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function TableDates({ table, onSave }: { table: TimeTable; onSave: (dates: { from: string; to: string } | null) => void }) {
  const today = toLocalDateKey(new Date());
  const [from, setFrom] = useState(table.autoFrom ?? today);
  const [to, setTo] = useState(table.autoTo ?? addDaysKey(today, 7));
  const wrong = !from || !to || to < from;
  return (
    <div className="mt-2 space-y-2 border-t border-border pt-2">
      <p className="text-xs text-muted">Use this routine by itself between these days, then go back to the usual one.</p>
      <div className="grid grid-cols-2 gap-2">
        <Input type="date" aria-label="First day" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" aria-label="Last day" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {wrong && <p className="text-xs text-red-500">The last day is before the first.</p>}
      <div className="flex justify-end gap-2">
        {table.autoFrom && (
          <Button size="sm" variant="ghost" onClick={() => onSave(null)}>
            Never switch
          </Button>
        )}
        <Button size="sm" disabled={wrong} onClick={() => onSave({ from, to })}>
          Save dates
        </Button>
      </div>
    </div>
  );
}

function DayMultiSelect({ currentDay, selected, onToggle }: { currentDay: number; selected: Set<number>; onToggle: (day: number) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {DAY_NAMES.map((name, i) =>
        i === currentDay ? null : (
          <label key={name} className="flex items-center gap-2 rounded-lg bg-background px-3 py-2 text-sm">
            <input type="checkbox" checked={selected.has(i)} onChange={() => onToggle(i)} className="h-4 w-4 rounded border-border" />
            {name}
          </label>
        )
      )}
    </div>
  );
}

function ApplyToDaysDialog({
  open,
  onClose,
  currentDay,
  wakeTime,
  sleepTime,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  currentDay: number;
  wakeTime: string;
  sleepTime: string;
  onApply: (days: number[]) => void;
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const toggle = (day: number) => {
    const next = new Set(selected);
    next.has(day) ? next.delete(day) : next.add(day);
    setSelected(next);
  };

  const submit = () => {
    if (selected.size === 0) return;
    onApply([...selected]);
    setSelected(new Set());
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Apply ${wakeTime}–${sleepTime} to…`}>
      <div className="space-y-3">
        <DayMultiSelect currentDay={currentDay} selected={selected} onToggle={toggle} />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={selected.size === 0}>
            Apply
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function CloneSlotDialog({
  open,
  onClose,
  currentDay,
  slotLabel,
  onClone,
}: {
  open: boolean;
  onClose: () => void;
  currentDay: number;
  slotLabel: string;
  onClone: (days: number[]) => void;
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const toggle = (day: number) => {
    const next = new Set(selected);
    next.has(day) ? next.delete(day) : next.add(day);
    setSelected(next);
  };

  const submit = () => {
    if (selected.size === 0) return;
    onClone([...selected]);
    setSelected(new Set());
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Clone "${slotLabel}" to…`}>
      <div className="space-y-3">
        <DayMultiSelect currentDay={currentDay} selected={selected} onToggle={toggle} />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={selected.size === 0}>
            Clone
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

interface SlotValues {
  startTime: string;
  endTime: string;
  label: string;
  notes: string | null;
  color: string;
  areaId: string | null;
}

function SlotDialog({
  slot,
  start,
  tableSlots,
  onClose,
  onSave,
  onRemove,
}: {
  slot?: TimeSlot;
  start: { day: number; startTime: string; endTime: string };
  /** The routine's other slots, to warn about overlaps. */
  tableSlots: TimeSlot[];
  onClose: () => void;
  onSave: (values: SlotValues) => void;
  onRemove?: () => void;
}) {
  const isEditing = !!slot;
  const [startTime, setStartTime] = useState(start.startTime);
  const [endTime, setEndTime] = useState(start.endTime);
  const [label, setLabel] = useState(slot?.label ?? '');
  const [notes, setNotes] = useState(slot?.notes ?? '');
  const [color, setColor] = useState(slot?.color ?? 'blue');
  const [areaId, setAreaId] = useState(slot?.areaId ?? null);
  const others = tableSlots.length && startTime && endTime ? slotsOverlapping({ id: slot?.id, tableId: tableSlots[0].tableId, dayOfWeek: start.day, startTime, endTime }, tableSlots) : [];

  const submit = () => {
    if (!label.trim()) return;
    onSave({ startTime, endTime, label: label.trim(), notes: notes.trim() || null, color, areaId });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={`${isEditing ? 'Edit time slot' : 'New time slot'}, ${DAY_NAMES[start.day]}`}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </Field>
          <Field label="End">
            <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </Field>
        </div>
        {others.length > 0 && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs">
            <AlertTriangle size={14} className="mt-px shrink-0 text-amber-500" />
            <span>
              Same time as {others.map((o) => `${o.label} (${o.startTime}–${o.endTime})`).join(', ')}. You can still save it.
            </span>
          </p>
        )}
        <Field label="What to do">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Deep work: Project X" autoFocus />
        </Field>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <AreaField value={areaId} onChange={setAreaId} />
        <Field label="Color">
          <div className="flex gap-2">
            {SLOT_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => setColor(c.value)}
                className={clsx('h-6 w-6 rounded-full', c.className, color === c.value && 'ring-2 ring-offset-2 ring-offset-surface ring-primary')}
                title={c.value}
              />
            ))}
          </div>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          {onRemove && (
            <Button
              variant="ghost"
              className="mr-auto text-red-500"
              onClick={() => {
                onRemove();
                onClose();
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!label.trim()}>
            {isEditing ? 'Save changes' : 'Add slot'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
