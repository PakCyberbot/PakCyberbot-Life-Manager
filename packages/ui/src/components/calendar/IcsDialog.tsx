import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { getApi, showToast, useBirthdaysStore, useCalendarStore } from '@life-manager/core';
import { eventsToIcs, parseIcs, toLocalDateKey } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';

/** Moves events to and from Google Calendar, Outlook or any other calendar, by file. */
export function IcsDialog({ onClose }: { onClose: () => void }) {
  const { events, importEvents } = useCalendarStore();
  const birthdays = useBirthdaysStore((s) => s.birthdays);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [simplified, setSimplified] = useState<string[] | null>(null);

  const doExport = async () => {
    const now = new Date();
    const bytes = new TextEncoder().encode(eventsToIcs(events, birthdays, now));
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const result = await getApi().system.saveFile({ name: `calendar-${toLocalDateKey(now)}.ics`, base64: btoa(binary) });
    if (result.ok) showToast('Calendar exported', { tone: 'success' });
    else if (!result.cancelled) showToast(result.error ?? "Couldn't save the file", { tone: 'error' });
  };

  const doImport = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy(true);
    setSimplified(null);
    try {
      const parsed = parseIcs(await picked.text());
      if (!parsed) return showToast("That isn't a calendar file. Pick one ending in .ics", { tone: 'error' });
      if (parsed.events.length === 0) return showToast('There are no events in that file');
      const { added, updated } = await importEvents(parsed.events);
      showToast(`${added} event${added === 1 ? '' : 's'} added${updated ? `, ${updated} updated` : ''}`, { tone: 'success' });
      if (parsed.simplified.length) setSimplified([...new Set(parsed.simplified)]);
      else onClose();
    } catch {
      showToast("Couldn't import that file", { tone: 'error' });
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <Dialog open onClose={onClose} title="Import or export" savesAsYouGo>
      <div className="space-y-5 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium">Bring events in</h3>
          <p className="text-muted">
            In Google Calendar on the web: Settings, then Import &amp; export, then Export. Unzip it and pick the .ics file here. Importing the same
            calendar again updates its events instead of doubling them.
          </p>
          <input ref={file} type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => void doImport(e.target.files?.[0])} />
          <Button size="sm" onClick={() => file.current?.click()} disabled={busy}>
            <Upload size={14} /> {busy ? 'Importing…' : 'Choose .ics file'}
          </Button>
          {simplified && (
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs">
              These repeat in a way this app doesn't have (every two weeks, for example), so only their first date was added:{' '}
              <span className="font-medium">{simplified.join(', ')}</span>
            </p>
          )}
        </section>
        <section className="space-y-2 border-t border-border pt-4">
          <h3 className="font-medium">Take events out</h3>
          <p className="text-muted">Saves every event and birthday as one file that Google Calendar, Outlook and Apple Calendar can import.</p>
          <Button size="sm" variant="outline" onClick={() => void doExport()} disabled={events.length + birthdays.length === 0}>
            <Download size={14} /> Export .ics file
          </Button>
        </section>
      </div>
    </Dialog>
  );
}
