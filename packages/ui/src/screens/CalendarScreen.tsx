import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Cake, CalendarClock, CalendarCheck2, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useBirthdaysStore, useCalendarStore, useUiFocusStore } from '@life-manager/core';
import {
  ageAtOccurrence,
  daysCovered,
  isPastEvent,
  nextBirthdayOccurrence,
  nextOccurrence,
  occurrencesBetween,
  occurrenceTimeLabel,
  eventStart,
  relativeDayLabel,
  REPEAT_LABEL,
  toLocalDateKey,
  upcomingOccurrences,
  type Birthday,
  type DatedItem,
  type ToggleableSectionId,
  type CalendarEvent,
  type EventOccurrence,
} from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../components/ui/FormControls';
import { EventDialog } from '../components/calendar/EventDialog';
import { eventColor } from '../components/calendar/eventColors';
import { CalendarGrid } from '../components/calendar/CalendarGrid';
import { DatedFilter, datedDetail, DatedLabel, openDatedItem, useDatedItems } from '../components/calendar/datedItems';
import { IcsDialog } from '../components/calendar/IcsDialog';
import { useRemembered } from '../lib/useRemembered';
import clsx from 'clsx';

type Tab = 'upcoming' | 'archived';
type View = 'month' | 'week' | 'day';

export function CalendarScreen({ onNavigate }: { onNavigate: (s: ToggleableSectionId) => void }) {
  const { events, fetchEvents, removeEvent, loaded } = useCalendarStore();
  const { birthdays, fetchBirthdays, addBirthday, updateBirthday, removeBirthday, loaded: birthdaysLoaded } = useBirthdaysStore();
  const [cursor, setCursor] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  /** The event form: an event being edited, or null for a new one, and the day it was opened from. */
  const [eventForm, setEventForm] = useState<{ event: CalendarEvent | null; day: Date } | null>(null);
  const [tab, setTab] = useRemembered<Tab>('calendar', 'upcoming', ['upcoming', 'archived']);
  const [view, setView] = useRemembered<View>('calendar-view', 'month', ['month', 'week', 'day']);
  const [icsOpen, setIcsOpen] = useState(false);
  const dated = useDatedItems();
  const [birthdayDialogOpen, setBirthdayDialogOpen] = useState(false);
  const [editingBirthday, setEditingBirthday] = useState<Birthday | null>(null);

  useEffect(() => {
    if (!loaded) fetchEvents();
    if (!birthdaysLoaded) fetchBirthdays();
  }, [loaded, fetchEvents, birthdaysLoaded, fetchBirthdays]);

  // Keyed by "month-day" (not a full date) so the same birthday matches every year the grid
  // renders it — distinct from eventsByDay above, which is keyed by one specific calendar date.
  const birthdaysByMonthDay = useMemo(() => {
    const map = new Map<string, Birthday[]>();
    for (const b of birthdays) {
      const key = `${b.month}-${b.day}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(b);
    }
    return map;
  }, [birthdays]);

  const upcomingBirthdays = useMemo(() => {
    const now = new Date();
    return [...birthdays].sort(
      (a, b) => nextBirthdayOccurrence(a, now).getTime() - nextBirthdayOccurrence(b, now).getTime()
    );
  }, [birthdays]);

  const gridDays = useMemo(() => {
    const day = (n: number) => new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + n);
    return view === 'day' ? [day(0)] : Array.from({ length: 7 }, (_x, i) => day(i - cursor.getDay()));
  }, [cursor, view]);
  const short = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const periodLabel =
    view === 'month'
      ? cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : view === 'day'
        ? cursor.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
        : `${short(gridDays[0])} – ${short(gridDays[6])}`;
  const step = (by: 1 | -1) =>
    setCursor(
      view === 'month'
        ? new Date(cursor.getFullYear(), cursor.getMonth() + by, 1)
        : new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + by * (view === 'week' ? 7 : 1))
    );
  const datedByDay = useMemo(() => {
    const map = new Map<string, DatedItem[]>();
    for (const item of dated) map.set(item.day, [...(map.get(item.day) ?? []), item]);
    return map;
  }, [dated]);
  const cells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = firstOfMonth.getDay(); // 0 = Sunday
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const days: { date: Date; inMonth: boolean }[] = [];
    for (let i = startOffset - 1; i >= 0; i--) days.push({ date: new Date(year, month, -i), inMonth: false });
    for (let d = 1; d <= daysInMonth; d++) days.push({ date: new Date(year, month, d), inMonth: true });
    while (days.length % 7 !== 0) {
      const last = days[days.length - 1].date;
      days.push({ date: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1), inMonth: false });
    }
    return days;
  }, [cursor]);

  const occurrencesByDay = useMemo(() => {
    const map = new Map<string, EventOccurrence[]>();
    const last = cells[cells.length - 1].date;
    const gridEnd = new Date(last.getFullYear(), last.getMonth(), last.getDate(), 23, 59, 59);
    for (const o of occurrencesBetween(events, cells[0].date, gridEnd)) {
      for (const key of daysCovered(o)) {
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(o);
      }
    }
    return map;
  }, [events, cells]);
  const eventsThisMonth = useMemo(() => {
    const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59);
    return occurrencesBetween(events, new Date(cursor.getFullYear(), cursor.getMonth(), 1), monthEnd).length;
  }, [events, cursor]);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const today = toLocalDateKey(now);

  const { upcoming, archived } = useMemo(() => {
    const past = events
      .filter((e) => isPastEvent(e, now))
      .map((event) => ({ event, start: eventStart(event), end: eventStart(event) }))
      .sort((a, b) => b.start.getTime() - a.start.getTime());
    return { upcoming: upcomingOccurrences(events, now), archived: past };
  }, [events, now]);

  const openEditDialog = (event: CalendarEvent, day?: Date) =>
    setEventForm({ event, day: day ?? nextOccurrence(event, new Date())?.start ?? eventStart(event) });

  // A Mind Map reference card can ask Calendar to jump to one event: show its month and open it.
  const { eventFocus, clearEventFocus } = useUiFocusStore();
  useEffect(() => {
    if (!eventFocus || !loaded) return;
    const event = events.find((e) => e.id === eventFocus);
    if (event) {
      setCursor(nextOccurrence(event, new Date())?.start ?? eventStart(event));
      setTab(isPastEvent(event, new Date()) ? 'archived' : 'upcoming');
      openEditDialog(event);
    }
    clearEventFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventFocus, loaded, events]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="mt-1 text-sm text-muted">
            {view === 'month' ? 'Click a day to add or view events.' : 'Drag an event to move it, or its lower edge to change how long it is.'} {eventsThisMonth > 0 && `${eventsThisMonth} event${eventsThisMonth === 1 ? '' : 's'} this month.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
            {(['month', 'week', 'day'] as const).map((v) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={clsx('rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors', view === v ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground')}
              >
                {v}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>
            Today
          </Button>
          <Button variant="outline" size="icon" title={`Previous ${view}`} onClick={() => step(-1)}>
            <ChevronLeft size={16} />
          </Button>
          <span className={clsx('text-center text-sm font-medium', view === 'day' ? 'w-52' : 'w-36')}>{periodLabel}</span>
          <Button variant="outline" size="icon" title={`Next ${view}`} onClick={() => step(1)}>
            <ChevronRight size={16} />
          </Button>
          <Button size="sm" onClick={() => setEventForm({ event: null, day: new Date(now.getFullYear(), now.getMonth(), now.getDate()) })}>
            <Plus size={14} /> New event
          </Button>
          <Button variant="outline" size="icon" title="Import or export (Google Calendar, .ics)" onClick={() => setIcsOpen(true)}>
            <ArrowLeftRight size={15} />
          </Button>
        </div>
      </div>

      <DatedFilter />

      {view !== 'month' && (
        <CalendarGrid
          days={gridDays}
          dated={dated}
          now={now}
          onOpenEvent={openEditDialog}
          onOpenDated={(i) => openDatedItem(i, onNavigate)}
          onNew={(day) => setEventForm({ event: null, day })}
          onOpenDay={
            view === 'week'
              ? (d) => {
                  setCursor(d);
                  setView('day');
                }
              : undefined
          }
        />
      )}

      <div className={clsx('overflow-hidden rounded-2xl border border-border', view !== 'month' && 'hidden')}>
        <div className="grid grid-cols-7 border-b border-border bg-surface/60 text-center text-xs font-medium text-muted">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
            <div key={d} className={clsx('py-2', (i === 0 || i === 6) && 'text-accentCalendar/70')}>
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map(({ date, inMonth }, i) => {
            const key = toLocalDateKey(date);
            const dayEvents = occurrencesByDay.get(key) ?? [];
            const dayBirthdays = birthdaysByMonthDay.get(`${date.getMonth() + 1}-${date.getDate()}`) ?? [];
            const dayDated = datedByDay.get(key) ?? [];
            const eventRoom = dayBirthdays.length > 0 ? 2 : 3;
            const datedRoom = Math.max(0, eventRoom - dayEvents.length);
            const more = Math.max(0, dayEvents.length - eventRoom) + Math.max(0, dayDated.length - datedRoom);
            const isToday = key === today;
            const isWeekend = date.getDay() === 0 || date.getDay() === 6;
            return (
              <button
                key={i}
                onClick={() => setSelectedDate(date)}
                className={clsx(
                  'flex min-h-[92px] flex-col items-start gap-1 border-b border-r border-border p-2 text-left transition-colors hover:bg-surface',
                  !inMonth && 'text-muted/50',
                  inMonth && isWeekend && 'bg-background/40',
                  (i + 1) % 7 === 0 && 'border-r-0'
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={clsx(
                      'flex h-6 w-6 items-center justify-center rounded-full text-xs transition-colors',
                      isToday && 'bg-primary font-semibold text-onPrimary ring-2 ring-primary/40 ring-offset-1 ring-offset-surface'
                    )}
                  >
                    {date.getDate()}
                  </span>
                  {dayBirthdays.length > 0 && <Cake size={13} className="shrink-0 text-accentLibrary" />}
                </div>
                <div className="flex w-full flex-1 flex-col gap-1 overflow-hidden">
                  {dayBirthdays.slice(0, 1).map((b) => (
                    <div key={b.id} className="flex items-center gap-1 truncate text-[11px] text-accentLibrary">
                      <span className="truncate">🎂 {b.name}</span>
                    </div>
                  ))}
                  {dayEvents.slice(0, eventRoom).map(({ event: e, start }) => (
                    <div key={`${e.id}:${start.getTime()}`} className="flex items-center gap-1 truncate text-[11px]">
                      <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', eventColor(e.color).className)} />
                      <span className="truncate">{e.title}</span>
                    </div>
                  ))}
                  {dayDated.slice(0, datedRoom).map((i) => (
                    <DatedLabel key={i.id} item={i} className="text-[11px]" />
                  ))}
                  {more > 0 && <span className="text-[11px] text-muted">+{more} more</span>}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
          {([
            ['upcoming', `Upcoming (${upcoming.length})`],
            ['archived', `Archived (${archived.length})`],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setTab(value)}
              className={clsx(
                'rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors',
                tab === value ? 'bg-surface text-accentCalendar shadow-sm' : 'text-muted hover:text-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'upcoming' ? (
          upcoming.length === 0 ? (
            <EmptyState icon={<CalendarClock size={28} />} title="No upcoming events" description="Click a day on the calendar above to add one." />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
              {upcoming.map((o) => (
                <EventCard key={o.event.id} occurrence={o} now={now} onEdit={() => openEditDialog(o.event, o.start)} onRemove={() => removeEvent(o.event.id)} />
              ))}
            </div>
          )
        ) : archived.length === 0 ? (
          <EmptyState icon={<CalendarCheck2 size={28} />} title="Nothing archived yet" description="Past events land here automatically once their date passes." />
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
            {archived.map((o) => (
              <EventCard key={o.event.id} occurrence={o} now={now} onEdit={() => openEditDialog(o.event)} onRemove={() => removeEvent(o.event.id)} />
            ))}
          </div>
        )}
      </div>

      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cake size={16} className="text-accentLibrary" />
            <h2 className="text-sm font-semibold">Birthdays</h2>
            <span className="text-xs text-muted">— a name + date that comes back every year, not a one-off event</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditingBirthday(null);
              setBirthdayDialogOpen(true);
            }}
          >
            <Plus size={14} /> Add birthday
          </Button>
        </div>
        {upcomingBirthdays.length === 0 ? (
          <p className="text-sm text-muted">No birthdays added yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {upcomingBirthdays.map((b) => {
              const occurrence = nextBirthdayOccurrence(b, now);
              const age = ageAtOccurrence(b, occurrence);
              return (
                <Card key={b.id} className="flex items-start gap-3 border-l-4 border-l-accentLibrary p-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.name}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {relativeDayLabel(occurrence.toISOString(), now)}
                      {age !== null && ` · turns ${age}`}
                    </p>
                    {b.notes && <p className="mt-1 text-xs text-muted">{b.notes}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      onClick={() => {
                        setEditingBirthday(b);
                        setBirthdayDialogOpen(true);
                      }}
                      className="text-muted hover:text-foreground"
                      title="Edit"
                    >
                      <Pencil size={13} />
                    </button>
                    <button onClick={() => removeBirthday(b.id)} className="text-muted hover:text-red-500" title="Delete">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </Card>

      {birthdayDialogOpen && (
        <BirthdayDialog
          birthday={editingBirthday}
          onClose={() => {
            setBirthdayDialogOpen(false);
            setEditingBirthday(null);
          }}
          onAdd={addBirthday}
          onUpdate={updateBirthday}
        />
      )}

      {selectedDate && (
        <DayDialog
          date={selectedDate}
          occurrences={occurrencesByDay.get(toLocalDateKey(selectedDate)) ?? []}
          dated={datedByDay.get(toLocalDateKey(selectedDate)) ?? []}
          onOpenDated={(i) => openDatedItem(i, onNavigate)}
          onClose={() => setSelectedDate(null)}
          onEdit={(o) => {
            setSelectedDate(null);
            openEditDialog(o.event, o.start);
          }}
          onNew={() => {
            setEventForm({ event: null, day: selectedDate });
            setSelectedDate(null);
          }}
          onRemove={removeEvent}
        />
      )}
      {icsOpen && <IcsDialog onClose={() => setIcsOpen(false)} />}
      {eventForm && <EventDialog event={eventForm.event} day={eventForm.day} onClose={() => setEventForm(null)} />}
    </div>
  );
}

function EventCard({
  occurrence,
  now,
  onEdit,
  onRemove,
}: {
  occurrence: EventOccurrence;
  now: Date;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { event } = occurrence;
  return (
    <Card className={clsx('flex items-start gap-3 border-l-4 p-3.5', eventColor(event.color).borderClassName)}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{event.title}</p>
        <p className="mt-0.5 text-xs text-muted">
          {relativeDayLabel(toLocalDateKey(occurrence.start), now)} · {isPastEvent(event, now) && event.allDay ? 'All day' : occurrenceTimeLabel(occurrence)}
          {event.repeat && event.repeat !== 'none' && ` · ${REPEAT_LABEL[event.repeat]}`}
        </p>
        {event.description && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{event.description}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button onClick={onEdit} className="text-muted hover:text-foreground" title="Edit">
          <Pencil size={13} />
        </button>
        <button onClick={onRemove} className="text-muted hover:text-red-500" title="Delete">
          <Trash2 size={13} />
        </button>
      </div>
    </Card>
  );
}

function DayDialog({
  date,
  occurrences,
  dated,
  onOpenDated,
  onClose,
  onEdit,
  onNew,
  onRemove,
}: {
  date: Date;
  occurrences: EventOccurrence[];
  dated: DatedItem[];
  onOpenDated: (i: DatedItem) => void;
  onClose: () => void;
  onEdit: (o: EventOccurrence) => void;
  onNew: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <Dialog open onClose={onClose} title={date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}>
      <div className="space-y-1.5">
        {occurrences.length + dated.length === 0 && <p className="text-sm text-muted">No events yet.</p>}
        {occurrences.map((o) => (
          <div key={o.event.id} className="flex items-center gap-2.5 rounded-lg bg-background px-3 py-2 text-sm">
            <span className={clsx('h-2 w-2 shrink-0 rounded-full', eventColor(o.event.color).className)} />
            <button onClick={() => onEdit(o)} className="min-w-0 flex-1 truncate text-left hover:text-accentCalendar">
              {o.event.title}
            </button>
            <span className="shrink-0 text-xs text-muted">{occurrenceTimeLabel(o)}</span>
            {(!o.event.repeat || o.event.repeat === 'none') && (
              <button onClick={() => onRemove(o.event.id)} title="Delete" className="shrink-0 text-muted hover:text-red-500">
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
        {dated.map((i) => (
          <button key={i.id} onClick={() => onOpenDated(i)} className="flex w-full items-center gap-2.5 rounded-lg bg-background px-3 py-2 text-left text-sm hover:text-accentCalendar">
            <DatedLabel item={i} className="flex-1 gap-2" />
            <span className="shrink-0 text-xs text-muted">{datedDetail(i)}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={onNew} autoFocus>
          <Plus size={14} /> New event
        </Button>
      </div>
    </Dialog>
  );
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function BirthdayDialog({
  birthday,
  onClose,
  onAdd,
  onUpdate,
}: {
  birthday: Birthday | null;
  onClose: () => void;
  onAdd: (input: { name: string; month: number; day: number; year?: number | null; notes?: string | null }) => Promise<Birthday>;
  onUpdate: (id: string, patch: Partial<Birthday>) => Promise<void>;
}) {
  const [name, setName] = useState(birthday?.name ?? '');
  const [month, setMonth] = useState(birthday?.month ?? new Date().getMonth() + 1);
  const [day, setDay] = useState(birthday?.day ?? new Date().getDate());
  const [year, setYear] = useState(birthday?.year ? String(birthday.year) : '');
  const [notes, setNotes] = useState(birthday?.notes ?? '');

  const daysInMonth = new Date(2024, month, 0).getDate(); // 2024: a leap year, so Feb 29 is always offerable
  useEffect(() => {
    if (day > daysInMonth) setDay(daysInMonth);
  }, [daysInMonth, day]);

  const submit = async () => {
    if (!name.trim()) return;
    const parsedYear = year.trim() ? Number(year.trim()) : null;
    if (birthday) {
      await onUpdate(birthday.id, { name: name.trim(), month, day, year: parsedYear, notes: notes.trim() || null });
    } else {
      await onAdd({ name: name.trim(), month, day, year: parsedYear, notes: notes.trim() || null });
    }
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={birthday ? 'Edit birthday' : 'Add birthday'}>
      <div className="space-y-4">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Who's birthday is this?" autoFocus />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Month" className="col-span-2">
            <Select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Day">
            <Select value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Birth year (optional — shows their age)">
          <Input
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="e.g. 1990"
            min={1900}
            max={new Date().getFullYear()}
          />
        </Field>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Gift ideas, how you know them, etc." />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim()}>
            {birthday ? 'Save changes' : 'Add birthday'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
