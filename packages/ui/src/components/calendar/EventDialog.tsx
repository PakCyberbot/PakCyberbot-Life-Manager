import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useCalendarStore } from '@life-manager/core';
import {
  eventStart,
  parseLocalDate,
  REMINDER_CHOICES,
  reminderMinutes,
  REPEAT_LABEL,
  toLocalDateKey,
  type CalendarEvent,
  type EventRepeat,
} from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field, Input, Select, Textarea } from '../ui/FormControls';
import { EVENT_COLORS } from './eventColors';

const timeInputValue = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Adds or edits an event on both apps. `day` is the occurrence it was opened from, so one day of a
 * repeating event can be cancelled on its own. */
export function EventDialog({ event, day, onClose }: { event?: CalendarEvent | null; day: Date; onClose: () => void }) {
  const { addEvent, updateEvent, removeEvent, skipOccurrence } = useCalendarStore();
  const start = event ? eventStart(event) : day;
  const end = event?.endAt ? parseLocalDate(event.endAt) : null;
  // A new event opened from a time grid starts at the hour that was clicked; from a plain day, at 9.
  const hasClickedTime = !event && (day.getHours() > 0 || day.getMinutes() > 0);

  const [title, setTitle] = useState(event?.title ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [allDay, setAllDay] = useState(!!event?.allDay);
  const [date, setDate] = useState(toLocalDateKey(start));
  const [time, setTime] = useState((event && !event.allDay) || hasClickedTime ? timeInputValue(start) : '09:00');
  const [endDate, setEndDate] = useState(end ? toLocalDateKey(end) : '');
  const [endTime, setEndTime] = useState(end && !event?.allDay ? timeInputValue(end) : '');
  const [color, setColor] = useState(event?.color ?? 'blue');
  const [repeat, setRepeat] = useState<EventRepeat>(event?.repeat ?? 'none');
  const [repeatUntil, setRepeatUntil] = useState(event?.repeatUntil ?? '');
  const [reminders, setReminders] = useState<Set<number>>(() => new Set(reminderMinutes({ reminders: event?.reminders })));

  const startAt = allDay ? date : new Date(`${date}T${time || '09:00'}`).toISOString();
  const endAt = allDay
    ? endDate && endDate !== date
      ? endDate
      : null
    : endTime
      ? new Date(`${endDate || date}T${endTime}`).toISOString()
      : null;
  const problem = !date
    ? 'Choose a date.'
    : endAt && parseLocalDate(endAt) < parseLocalDate(startAt)
      ? 'It ends before it starts.'
      : repeat !== 'none' && repeatUntil && repeatUntil < date
        ? 'The repeat ends before the first day.'
        : null;

  const submit = async () => {
    if (!title.trim() || problem) return;
    const fields = {
      title: title.trim(),
      description: description.trim() || null,
      startAt,
      endAt,
      color,
      repeat,
      repeatUntil: repeat === 'none' ? null : repeatUntil || null,
      reminders: [...reminders].sort((a, b) => a - b).join(','),
    };
    if (event) await updateEvent(event.id, { ...fields, allDay: allDay ? 1 : 0 });
    else await addEvent({ ...fields, allDay });
    onClose();
  };

  const toggleReminder = (minutes: number) => {
    const next = new Set(reminders);
    if (!next.delete(minutes)) next.add(minutes);
    setReminders(next);
  };

  const repeats = event && event.repeat && event.repeat !== 'none';

  return (
    <Dialog open onClose={onClose} title={event ? 'Edit event' : 'New event'}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event title" autoFocus />
        </Field>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="h-4 w-4 rounded border-border" />
          All day
        </label>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts">
            <Input
              type="date"
              value={date}
              onChange={(e) => {
                // Moving the start keeps a multi-day event the same length.
                if (endDate && e.target.value && date) {
                  const days = Math.round((parseLocalDate(endDate).getTime() - parseLocalDate(date).getTime()) / 86_400_000);
                  const s = parseLocalDate(e.target.value);
                  setEndDate(toLocalDateKey(new Date(s.getFullYear(), s.getMonth(), s.getDate() + days)));
                }
                setDate(e.target.value);
              }}
            />
          </Field>
          {!allDay && (
            <Field label="Time">
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          )}
          <Field label={allDay ? 'Last day (optional)' : 'Ends on (optional)'}>
            <Input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          {!allDay && (
            <Field label="End time (optional)">
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </Field>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Repeat">
            <Select value={repeat} onChange={(e) => setRepeat(e.target.value as EventRepeat)}>
              {(Object.keys(REPEAT_LABEL) as EventRepeat[]).map((r) => (
                <option key={r} value={r}>
                  {REPEAT_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>
          {repeat !== 'none' && (
            <Field label="Until (optional)">
              <Input type="date" value={repeatUntil} min={date} onChange={(e) => setRepeatUntil(e.target.value)} />
            </Field>
          )}
        </div>

        <Field label="Remind me">
          <div className="flex flex-wrap gap-1.5">
            {REMINDER_CHOICES.map(({ minutes, label }) => (
              <button
                key={minutes}
                type="button"
                aria-pressed={reminders.has(minutes)}
                onClick={() => toggleReminder(minutes)}
                className={clsx(
                  'rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                  reminders.has(minutes)
                    ? 'border-accentCalendar bg-accentCalendar/10 text-accentCalendar'
                    : 'border-border text-muted hover:text-foreground'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Colour">
          <div className="flex gap-2">
            {EVENT_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={c.label}
                aria-pressed={color === c.value}
                onClick={() => setColor(c.value)}
                className={clsx(
                  'h-7 w-7 rounded-full transition-all',
                  c.className,
                  color === c.value ? 'ring-2 ring-foreground ring-offset-2 ring-offset-surface' : 'opacity-50 hover:opacity-80'
                )}
              />
            ))}
          </div>
        </Field>

        <Field label="Description (optional)">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Place, link, anything to remember" />
        </Field>

        {title.trim() && problem && <p className="text-xs text-red-500">{problem}</p>}
        {repeats && <p className="text-xs text-muted">Changes apply to every repeat of this event.</p>}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {event && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={async () => {
                await removeEvent(event.id);
                onClose();
              }}
            >
              <Trash2 size={13} /> {repeats ? 'Delete all' : 'Delete'}
            </Button>
          )}
          {repeats && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                await skipOccurrence(event.id, toLocalDateKey(day));
                onClose();
              }}
            >
              Skip {day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim() || !!problem}>
              {event ? 'Save' : 'Add event'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
