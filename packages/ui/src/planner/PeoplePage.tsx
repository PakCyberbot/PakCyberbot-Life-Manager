import { useEffect, useState } from 'react';
import { Cake, Gift, Mail, MessageCircle, Phone, Plus, Users } from 'lucide-react';
import clsx from 'clsx';
import { getApi, showToast, useBirthdaysStore, usePeopleStore } from '@life-manager/core';
import { ageAtOccurrence, daysBetweenKeys, daysSinceTouchDue, nextBirthdayOccurrence, toLocalDateKey, type Birthday, type Person } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../components/ui/FormControls';
import { Page, RowActions } from './bits';

const EVERY = [
  [7, 'Every week'],
  [14, 'Every two weeks'],
  [30, 'Every month'],
  [90, 'Every three months'],
  [180, 'Twice a year'],
] as const;

export function PeoplePage({ onBack }: { onBack?: () => void }) {
  const { items: people, loaded, fetch, update, remove } = usePeopleStore();
  const { birthdays, loaded: birthdaysLoaded, fetchBirthdays } = useBirthdaysStore();
  const [form, setForm] = useState<{ person: Person | null } | null>(null);
  useEffect(() => {
    if (!loaded) void fetch();
    if (!birthdaysLoaded) void fetchBirthdays();
  }, [loaded, fetch, birthdaysLoaded, fetchBirthdays]);

  const now = new Date();
  const today = toLocalDateKey(now);
  const sorted = [...people].sort((a, b) => (daysSinceTouchDue(b, today) ?? -9999) - (daysSinceTouchDue(a, today) ?? -9999) || a.name.localeCompare(b.name));

  return (
    <Page
      title="People"
      subtitle="The ones worth keeping up with."
      onBack={onBack}
      action={
        <Button onClick={() => setForm({ person: null })}>
          <Plus size={16} /> Add person
        </Button>
      }
    >
      {loaded && people.length === 0 ? (
        <EmptyState icon={<Users size={28} />} title="No people yet" description="Add someone and get a nudge when it's been too long." />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {sorted.map((p) => {
            const late = daysSinceTouchDue(p, today);
            const birthday = birthdays.find((b) => b.id === p.birthdayId);
            const next = birthday && nextBirthdayOccurrence(birthday, now);
            const days = next ? daysBetweenKeys(today, toLocalDateKey(next)) : null;
            const age = birthday && next ? ageAtOccurrence(birthday, next) : null;
            const ago = p.lastTalked ? daysBetweenKeys(p.lastTalked, today) : null;
            return (
              <Card key={p.id} className="space-y-3 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accentPeople/10 font-semibold text-accentPeople">{p.name.slice(0, 1).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className={clsx('text-xs', late !== null && late >= 0 ? 'text-amber-500' : 'text-muted')}>
                      {[p.relation, ago === null ? null : ago === 0 ? 'talked today' : ago === 1 ? 'talked yesterday' : `talked ${ago} days ago`].filter(Boolean).join(' · ') || 'No contact noted yet'}
                    </p>
                  </div>
                  <RowActions name={p.name} onEdit={() => setForm({ person: p })} onRemove={() => void remove(p.id)} />
                </div>
                {days !== null && (
                  <p className="flex items-center gap-2 text-xs">
                    <Cake size={14} className="shrink-0 text-accentLibrary" />
                    {days === 0 ? 'Birthday today' : days === 1 ? 'Birthday tomorrow' : `Birthday in ${days} days`}
                    {age ? `, turning ${age}` : ''}
                  </p>
                )}
                {p.giftIdeas && (
                  <p className="flex gap-2 text-xs">
                    <Gift size={14} className="shrink-0 text-accentPeople" /> <span className="line-clamp-2 whitespace-pre-line">{p.giftIdeas}</span>
                  </p>
                )}
                {p.notes && <p className="line-clamp-3 whitespace-pre-line text-xs text-muted">{p.notes}</p>}
                <div className="-mx-1.5 flex items-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={ago === 0}
                    onClick={() => {
                      void update(p.id, { lastTalked: today });
                      showToast(`Noted that you talked to ${p.name} today.`, { tone: 'success' });
                    }}
                  >
                    <MessageCircle size={14} /> Talked today
                  </Button>
                  {p.phone && (
                    <Button size="sm" variant="ghost" aria-label={`Call ${p.name}`} title={p.phone} onClick={() => void getApi().system.openExternal(`tel:${p.phone!.replace(/[^\d+]/g, '')}`)}>
                      <Phone size={14} />
                    </Button>
                  )}
                  {p.email && (
                    <Button size="sm" variant="ghost" aria-label={`Email ${p.name}`} title={p.email} onClick={() => void getApi().system.openExternal(`mailto:${encodeURIComponent(p.email!)}`)}>
                      <Mail size={14} />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {form && <PersonDialog person={form.person} birthdays={birthdays} taken={people.map((p) => p.birthdayId)} onClose={() => setForm(null)} />}
    </Page>
  );
}

function PersonDialog({ person, birthdays, taken, onClose }: { person: Person | null; birthdays: Birthday[]; taken: (string | null | undefined)[]; onClose: () => void }) {
  const { add, update } = usePeopleStore();
  const { addBirthday, updateBirthday } = useBirthdaysStore();
  const linked = birthdays.find((b) => b.id === person?.birthdayId);
  const [v, setV] = useState({
    name: person?.name ?? '',
    relation: person?.relation ?? '',
    phone: person?.phone ?? '',
    email: person?.email ?? '',
    giftIdeas: person?.giftIdeas ?? '',
    notes: person?.notes ?? '',
    every: person?.contactEveryDays ?? 0,
    month: linked?.month ?? 0,
    day: linked?.day ?? 1,
    year: linked?.year ? String(linked.year) : '',
  });
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  // Someone already on the Calendar's birthday list isn't added there twice.
  const known = linked ?? birthdays.find((b) => !taken.includes(b.id) && b.name.trim().toLowerCase() === v.name.trim().toLowerCase());

  const save = async () => {
    const name = v.name.trim();
    if (!name) return;
    let birthdayId = person?.birthdayId ?? null;
    if (v.month) {
      const date = { month: v.month, day: Math.min(v.day, new Date(2024, v.month, 0).getDate()), year: Number(v.year) || null };
      if (known) {
        await updateBirthday(known.id, date);
        birthdayId = known.id;
      } else birthdayId = (await addBirthday({ name, ...date })).id;
    } else birthdayId = known && !linked ? known.id : null;
    const text = (s: string) => s.trim() || null;
    const values = { name, relation: text(v.relation), phone: text(v.phone), email: text(v.email), giftIdeas: text(v.giftIdeas), notes: text(v.notes), contactEveryDays: v.every || null, birthdayId };
    if (person) await update(person.id, values);
    else await add({ ...values, lastTalked: null });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={person ? 'Edit person' : 'Add person'}>
      <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), void save())}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input autoFocus value={v.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Who they are">
            <Input value={v.relation} onChange={(e) => set({ relation: e.target.value })} placeholder="Cousin, mentor…" />
          </Field>
          <Field label="Phone">
            <Input type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <Input type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
        </div>
        <Field label="Remind me to get in touch">
          <Select value={v.every} onChange={(e) => set({ every: Number(e.target.value) })}>
            <option value={0}>Never</option>
            {EVERY.map(([days, label]) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-[2fr_1fr_1.3fr] gap-3">
          <Field label="Birthday">
            <Select value={v.month} onChange={(e) => set({ month: Number(e.target.value) })}>
              <option value={0}>Not set</option>
              {Array.from({ length: 12 }, (_, m) => (
                <option key={m} value={m + 1}>
                  {new Date(2024, m, 1).toLocaleDateString(undefined, { month: 'long' })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Day">
            <Input type="number" min={1} max={31} disabled={!v.month} value={v.day} onChange={(e) => set({ day: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })} />
          </Field>
          <Field label="Year (optional)">
            <Input type="number" min={1900} max={2100} disabled={!v.month} value={v.year} onChange={(e) => set({ year: e.target.value })} />
          </Field>
        </div>
        <Field label="Gift ideas">
          <Textarea rows={2} value={v.giftIdeas} onChange={(e) => set({ giftIdeas: e.target.value })} />
        </Field>
        <Field label="Notes">
          <Textarea rows={2} value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!v.name.trim()}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
