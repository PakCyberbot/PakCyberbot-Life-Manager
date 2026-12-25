import { useEffect, useMemo, useState } from 'react';
import { useBirthdaysStore, useCalendarStore, useUiFocusStore } from '@life-manager/core';
import {
  ageAtOccurrence,
  eventStart,
  isPastEvent,
  nextBirthdayOccurrence,
  nextOccurrence,
  occurrenceTimeLabel,
  relativeDayLabel,
  REPEAT_LABEL,
  toLocalDateKey,
  upcomingOccurrences,
  type CalendarEvent,
} from '@life-manager/shared';
import {
  Button,
  Card,
  datedDetail,
  DatedFilter,
  DatedLabel,
  EmptyState,
  EventDialog,
  eventColor,
  IcsDialog,
  openDatedItem,
  useDatedItems,
} from '@life-manager/ui';
import { ArrowLeftRight, Cake, CalendarCheck2, CalendarClock, Plus, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { SectionHeader } from '../../components/SectionHeader';
import { isMobileSection, type MobileScreenId } from '../../navigation';

type Tab = 'upcoming' | 'archived';

export function CalendarView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { events, fetchEvents, removeEvent, loaded } = useCalendarStore();
  const { birthdays, fetchBirthdays, loaded: birthdaysLoaded } = useBirthdaysStore();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [icsOpen, setIcsOpen] = useState(false);
  const [form, setForm] = useState<{ event: CalendarEvent | null; day: Date } | null>(null);

  useEffect(() => {
    if (!loaded) fetchEvents();
    if (!birthdaysLoaded) fetchBirthdays();
  }, [loaded, fetchEvents, birthdaysLoaded, fetchBirthdays]);

  // A tapped reminder, or Today's list, asks for one event.
  const { eventFocus, clearEventFocus } = useUiFocusStore();
  useEffect(() => {
    if (!eventFocus || !loaded) return;
    const event = events.find((e) => e.id === eventFocus);
    if (event) setForm({ event, day: nextOccurrence(event, new Date())?.start ?? eventStart(event) });
    clearEventFocus();
  }, [eventFocus, loaded, events, clearEventFocus]);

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

  // Tasks, bills and so on sit between the events, by day. Late ones stay until they're done.
  const dated = useDatedItems();
  const today = toLocalDateKey(now);
  const upcomingDated = dated.filter((i) => !i.done && (i.day >= today || i.kind !== 'appointment'));
  const list = tab === 'upcoming' ? upcoming : archived;
  const rows = [
    ...list.map((o) => ({ day: toLocalDateKey(o.start), at: o.event.allDay ? 0 : o.start.getTime(), occurrence: o, item: null })),
    ...(tab === 'upcoming' ? upcomingDated : []).map((item) => ({ day: item.day, at: item.at?.getTime() ?? 0, occurrence: null, item })),
  ];
  if (tab === 'upcoming') rows.sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at);

  return (
    <div>
      <SectionHeader
        title="Calendar"
        subtitle="Tap an event to change it"
        onBack={() => onNavigate('more')}
        right={
          <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Import or export" onClick={() => setIcsOpen(true)}>
            <ArrowLeftRight size={15} />
          </Button>
          <Button size="sm" onClick={() => setForm({ event: null, day: new Date(now.getFullYear(), now.getMonth(), now.getDate()) })}>
            <Plus size={14} /> Event
          </Button>
          </div>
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
          ['upcoming', `Upcoming (${upcoming.length + upcomingDated.length})`],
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

      {tab === 'upcoming' && (
        <div className="mb-3">
          <DatedFilter />
        </div>
      )}

      {rows.length === 0 ? (
        tab === 'upcoming' ? (
          <EmptyState icon={<CalendarClock size={24} />} title="No upcoming events" description="Tap + Event to add one." />
        ) : (
          <EmptyState icon={<CalendarCheck2 size={24} />} title="Nothing archived yet" description="Past events land here automatically." />
        )
      ) : (
        <div className="space-y-2.5">
          {rows.map(({ occurrence: o, item }) => {
            if (item) {
              return (
                <Card
                  key={`${item.kind}:${item.id}`}
                  onClick={() => openDatedItem(item, (s) => isMobileSection(s) && onNavigate(s))}
                  className="flex items-center gap-3 border-dashed px-3.5 py-2.5"
                >
                  <DatedLabel item={item} className="flex-1 gap-2 text-sm" />
                  <span className={clsx('shrink-0 text-xs', item.day < today ? 'text-red-500' : 'text-muted')}>
                    {relativeDayLabel(item.day, now)}
                    {item.at && ` · ${datedDetail(item).split(' · ')[1]}`}
                  </span>
                </Card>
              );
            }
            const e = o.event;
            return (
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
            );
          })}
        </div>
      )}

      {icsOpen && <IcsDialog onClose={() => setIcsOpen(false)} />}
      {form && <EventDialog event={form.event} day={form.day} onClose={() => setForm(null)} />}
    </div>
  );
}
