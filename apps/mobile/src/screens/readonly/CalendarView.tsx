import { useEffect, useMemo, useState } from 'react';
import { useBirthdaysStore, useCalendarStore } from '@life-manager/core';
import {
  ageAtOccurrence,
  eventStart,
  isPastEvent,
  nextBirthdayOccurrence,
  occurrenceTimeLabel,
  relativeDayLabel,
  REPEAT_LABEL,
  toLocalDateKey,
  upcomingOccurrences,
  type CalendarEvent,
} from '@life-manager/shared';
import { Button, Card, EmptyState, EventDialog, eventColor } from '@life-manager/ui';
import { Cake, CalendarCheck2, CalendarClock, Plus, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { SectionHeader } from '../../components/SectionHeader';
import type { MobileScreenId } from '../../navigation';

type Tab = 'upcoming' | 'archived';

export function CalendarView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { events, fetchEvents, removeEvent, loaded } = useCalendarStore();
  const { birthdays, fetchBirthdays, loaded: birthdaysLoaded } = useBirthdaysStore();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [form, setForm] = useState<{ event: CalendarEvent | null; day: Date } | null>(null);

  useEffect(() => {
    if (!loaded) fetchEvents();
    if (!birthdaysLoaded) fetchBirthdays();
  }, [loaded, fetchEvents, birthdaysLoaded, fetchBirthdays]);

  const now = new Date();

  // Add/edit is desktop-only (see CalendarScreen.tsx) — this is a plain, soonest-first read, same
  // "view-only" treatment the rest of mobile's Calendar already gets.
  const upcomingBirthdays = useMemo(
    () => [...birthdays].sort((a, b) => nextBirthdayOccurrence(a, now).getTime() - nextBirthdayOccurrence(b, now).getTime()),
    [birthdays] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const { upcoming, archived } = useMemo(() => {
    const past = events
      .filter((e) => isPastEvent(e, now))
      .map((event) => ({ event, start: eventStart(event), end: eventStart(event) }))
      .sort((a, b) => b.start.getTime() - a.start.getTime());
    return { upcoming: upcomingOccurrences(events, now), archived: past };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  const list = tab === 'upcoming' ? upcoming : archived;

  return (
    <div>
      <SectionHeader
        title="Calendar"
        subtitle="Tap an event to change it"
        onBack={() => onNavigate('more')}
        right={
          <Button size="sm" onClick={() => setForm({ event: null, day: new Date(now.getFullYear(), now.getMonth(), now.getDate()) })}>
            <Plus size={14} /> Event
          </Button>
        }
      />

      {upcomingBirthdays.length > 0 && (
        <div className="mb-3 space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <Cake size={13} className="text-accentLibrary" /> Birthdays
          </p>
          {upcomingBirthdays.slice(0, 3).map((b) => {
            const occurrence = nextBirthdayOccurrence(b, now);
            const age = ageAtOccurrence(b, occurrence);
            return (
              <Card key={b.id} className="flex items-center gap-3 p-3">
                <span className="text-lg">🎂</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{b.name}</p>
                  <p className="text-xs text-muted">
                    {relativeDayLabel(occurrence.toISOString(), now)}
                    {age !== null && ` · turns ${age}`}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mb-3 inline-flex w-full items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
        {([
          ['upcoming', `Upcoming (${upcoming.length})`],
          ['archived', `Archived (${archived.length})`],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={clsx(
              'flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
              tab === value ? 'bg-surface text-accentCalendar shadow-sm' : 'text-muted'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        tab === 'upcoming' ? (
          <EmptyState icon={<CalendarClock size={24} />} title="No upcoming events" description="Tap + Event to add one." />
        ) : (
          <EmptyState icon={<CalendarCheck2 size={24} />} title="Nothing archived yet" description="Past events land here automatically." />
        )
      ) : (
        <div className="space-y-2.5">
          {list.map((o) => ({ ...o, e: o.event })).map(({ e, ...o }) => (
            <Card key={e.id} onClick={() => setForm({ event: e, day: o.start })} className="flex items-start gap-3 p-3.5">
              <div className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', eventColor(e.color).className)} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{e.title}</p>
                <p className="text-xs text-muted">
                  {relativeDayLabel(toLocalDateKey(o.start), now)}
                  {tab === 'upcoming' && ` · ${occurrenceTimeLabel(o)}`}
                  {e.repeat && e.repeat !== 'none' && ` · ${REPEAT_LABEL[e.repeat]}`}
                </p>
                {e.description && <p className="mt-1 text-xs text-muted">{e.description}</p>}
              </div>
              {tab === 'archived' && (
                <button
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void removeEvent(e.id);
                  }}
                  className="-m-2 shrink-0 p-2 text-muted active:text-red-500"
                  title="Delete"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </Card>
          ))}
        </div>
      )}

      {form && <EventDialog event={form.event} day={form.day} onClose={() => setForm(null)} />}
    </div>
  );
}
