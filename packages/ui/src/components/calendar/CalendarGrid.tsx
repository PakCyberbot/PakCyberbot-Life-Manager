import { useMemo, useState } from 'react';
import { useCalendarStore, useSettingsStore } from '@life-manager/core';
import {
  DAY_MINUTES,
  daysBetweenKeys,
  daysCovered,
  fromMinutesOfDay,
  moveEventPatch,
  occurrencesBetween,
  toLocalDateKey,
  type CalendarEvent,
  type DatedItem,
  type EventOccurrence,
} from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { DatedLabel } from './datedItems';
import { eventColor } from './eventColors';
import { TimeGrid, type GridItem } from './TimeGrid';
import clsx from 'clsx';

interface Move {
  occurrence: EventOccurrence;
  start: Date;
  end: Date;
}

const occurrenceId = (o: EventOccurrence) => `${o.event.id}@${toLocalDateKey(o.start)}`;

/** The week and day views. */
export function CalendarGrid({
  days,
  dated,
  now,
  onOpenEvent,
  onOpenDated,
  onNew,
  onOpenDay,
}: {
  days: Date[];
  dated: DatedItem[];
  now: Date;
  onOpenEvent: (e: CalendarEvent, day: Date) => void;
  onOpenDated: (i: DatedItem) => void;
  onNew: (at: Date) => void;
  onOpenDay?: (day: Date) => void;
}) {
  const { events, updateEvent, addEvent, skipOccurrence } = useCalendarStore();
  const use24h = useSettingsStore((s) => s.clockTimeFormat === '24h');
  const [asking, setAsking] = useState<Move | null>(null);
  const first = days[0];
  const firstKey = toLocalDateKey(first);

  // By calendar day plus the time on the clock, so a day with a clock change still lines up.
  const minuteOf = (d: Date) => daysBetweenKeys(firstKey, toLocalDateKey(d)) * DAY_MINUTES + d.getHours() * 60 + d.getMinutes();
  const dateOf = (min: number) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + Math.floor(min / DAY_MINUTES), 0, ((min % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES);

  const { timed, allDay } = useMemo(() => {
    const last = days[days.length - 1];
    const all = occurrencesBetween(events, first, new Date(last.getFullYear(), last.getMonth(), last.getDate(), 23, 59, 59));
    const isLong = (o: EventOccurrence) => !!o.event.allDay || o.end.getTime() - o.start.getTime() >= DAY_MINUTES * 60_000;
    return { timed: all.filter((o) => !isLong(o)), allDay: all.filter(isLong) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, firstKey, days.length]);

  const items: GridItem[] = [
    ...timed.map((o) => ({
      id: occurrenceId(o),
      start: minuteOf(o.start),
      length: Math.max(15, minuteOf(o.end) - minuteOf(o.start)),
      title: o.event.title,
      color: o.event.color,
      movable: true,
      faded: o.end < now,
    })),
    ...dated
      .filter((d) => d.at && days.some((day) => toLocalDateKey(day) === d.day))
      .map((d) => ({ id: `dated:${d.id}`, start: minuteOf(d.at!), length: 60, title: d.title, color: 'emerald', movable: false, faded: d.at! < now })),
  ];

  const save = async ({ occurrence, start, end }: Move, onlyThis: boolean) => {
    setAsking(null);
    const { event } = occurrence;
    const patch = moveEventPatch(event, occurrence, start, end);
    if (!onlyThis) return updateEvent(event.id, patch);
    // The moved day becomes its own event, and the series leaves that day out.
    await addEvent({
      title: event.title,
      description: event.description,
      startAt: start.toISOString(),
      endAt: patch.endAt ? end.toISOString() : null,
      allDay: false,
      color: event.color,
      reminders: event.reminders,
    });
    await skipOccurrence(event.id, toLocalDateKey(occurrence.start));
  };

  const formatTime = (m: number) => (use24h ? fromMinutesOfDay(m) : new Date(2000, 0, 1, 0, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: m % 60 ? '2-digit' : undefined }));

  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <TimeGrid
        key={`${firstKey}:${days.length}`}
        columns={days.map((d) => ({
          key: toLocalDateKey(d),
          label: d.toLocaleDateString(undefined, { weekday: 'short' }),
          sublabel: String(d.getDate()),
          isToday: toLocalDateKey(d) === toLocalDateKey(now),
          onHeaderClick: onOpenDay && (() => onOpenDay(d)),
        }))}
        items={items}
        now={minuteOf(now)}
        formatTime={formatTime}
        topRow={days.map((d) => {
          const key = toLocalDateKey(d);
          return (
            <div className="space-y-0.5 p-1">
              {allDay
                .filter((o) => daysCovered(o).includes(key))
                .map((o) => (
                  <button
                    key={occurrenceId(o)}
                    onClick={() => onOpenEvent(o.event, o.start)}
                    title={o.event.title}
                    className={clsx('block w-full truncate rounded px-1.5 py-0.5 text-left text-xs', eventColor(o.event.color).tintClassName)}
                  >
                    {o.event.title}
                  </button>
                ))}
              {dated
                .filter((i) => i.day === key && !i.at)
                .map((i) => (
                  <button key={i.id} onClick={() => onOpenDated(i)} className="block w-full rounded px-1.5 py-0.5 text-left text-xs hover:bg-surface">
                    <DatedLabel item={i} />
                  </button>
                ))}
            </div>
          );
        })}
        onOpen={(id) => {
          const o = timed.find((t) => occurrenceId(t) === id);
          if (o) return onOpenEvent(o.event, o.start);
          const d = dated.find((i) => `dated:${i.id}` === id);
          if (d) onOpenDated(d);
        }}
        onChange={(id, start, length) => {
          const occurrence = timed.find((t) => occurrenceId(t) === id);
          if (!occurrence) return;
          const move = { occurrence, start: dateOf(start), end: dateOf(start + length) };
          if (occurrence.event.repeat && occurrence.event.repeat !== 'none') setAsking(move);
          else void save(move, false);
        }}
        onCreate={(start) => onNew(dateOf(start))}
      />
      {asking && (
        <Dialog open onClose={() => setAsking(null)} title={`Move “${asking.occurrence.event.title}”`} savesAsYouGo>
          <p className="text-sm text-muted">This event repeats. What should move?</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void save(asking, true)}>
              Only this day
            </Button>
            <Button onClick={() => void save(asking, false)}>Every time</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
