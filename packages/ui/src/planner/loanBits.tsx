import { useEffect, useState } from 'react';
import { getApi, useLoansStore, usePeopleStore, useSettingsStore } from '@life-manager/core';

/** The people already known, suggested in an `<Input list={KNOWN_PEOPLE}>` while typing. */
export const KNOWN_PEOPLE = 'known-people';
export function KnownPeople() {
  const people = usePeopleStore();
  const loans = useLoansStore();
  useEffect(() => {
    for (const s of [people, loans]) if (!s.loaded) void s.fetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const names = [...new Set([...people.items.map((p) => p.name), ...loans.items.map((l) => l.person)])].sort();
  return (
    <datalist id={KNOWN_PEOPLE}>
      {names.map((n) => (
        <option key={n} value={n} />
      ))}
    </datalist>
  );
}

/** Says whether this device will remind about a loan: on the phone every reminder starts switched off. */
export function LoanReminderNote() {
  const prefs = useSettingsStore((s) => s.prefs);
  const [phone, setPhone] = useState<boolean | null>(null);
  useEffect(() => {
    void getApi()
      .system.getDeviceSettings()
      .then((d) => setPhone(d === null));
  }, []);
  if (phone === null) return null;
  const on = (phone ? prefs.remindersMobile : prefs.remindersDesktop).money;
  return on ? (
    <p className="text-xs text-muted">You'll be reminded the day before, on the day, and each week after until it's settled.</p>
  ) : (
    <p className="text-xs text-amber-500">Reminders for bills and loans are off on {phone ? 'this phone' : 'your computers'}. Turn them on in Settings, Reminders.</p>
  );
}
