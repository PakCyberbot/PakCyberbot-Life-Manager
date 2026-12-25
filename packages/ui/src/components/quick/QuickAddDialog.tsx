import { useMemo, useState } from 'react';
import { CalendarDays, CheckSquare, Inbox, Link2, NotebookPen, Wallet, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import {
  showToast,
  useCalendarStore,
  useInboxStore,
  useLoansStore,
  useMoneyStore,
  useNotesStore,
  useQuickAddStore,
  useSettingsStore,
  useTasksStore,
  useVideosStore,
  useWebLinksStore,
} from '@life-manager/core';
import { formatDate, parseQuick, toLocalDateKey, type QuickKind, type QuickParse } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field, Input, Select, Textarea } from '../ui/FormControls';
import { KNOWN_PEOPLE, KnownPeople, LoanReminderNote } from '../../planner/loanBits';

const KINDS: { id: QuickKind; label: string; icon: LucideIcon }[] = [
  { id: 'task', label: 'Task', icon: CheckSquare },
  { id: 'event', label: 'Event', icon: CalendarDays },
  { id: 'money', label: 'Money', icon: Wallet },
  { id: 'link', label: 'Link', icon: Link2 },
  { id: 'note', label: 'Note', icon: NotebookPen },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
];

const isYouTube = (url: string) => /^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(url);

/** Mounted once by each app. */
export function QuickAddHost() {
  const { open, text, kind, onSaved, close } = useQuickAddStore();
  return open ? <QuickAddDialog initialText={text} initialKind={kind} onSaved={onSaved} onClose={close} /> : null;
}

function QuickAddDialog({
  initialText,
  initialKind,
  onSaved,
  onClose,
}: {
  initialText: string;
  initialKind: QuickKind | null;
  onSaved: (() => void) | null;
  onClose: () => void;
}) {
  const currency = useSettingsStore((s) => s.currency);
  const [text, setText] = useState(initialText);
  const [chosenKind, setChosenKind] = useState<QuickKind | null>(initialKind);
  /** What was corrected by hand; everything else keeps following the text. */
  const [edits, setEdits] = useState<Partial<QuickParse>>({});
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const parsed = useMemo(() => parseQuick(text, new Date()), [text]);
  const kind = chosenKind ?? parsed.kind;
  const v: QuickParse = { ...parsed, ...edits, kind };
  const isLoan = kind === 'money' && (v.moneyType === 'lent' || v.moneyType === 'borrowed');
  const edit = (patch: Partial<QuickParse>) => setEdits((e) => ({ ...e, ...patch }));

  const ready =
    kind === 'link' ? !!v.url : kind === 'inbox' ? !!text.trim() : kind === 'money' ? !!v.amount && v.amount > 0 && (!isLoan || !!v.person?.trim()) : !!v.title && (kind !== 'event' || !!v.date);

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    const today = toLocalDateKey(new Date());
    if (kind === 'task') {
      await useTasksStore.getState().addTask({ title: v.title, dueDate: v.date, priority: v.priority });
      showToast('Added to Quick Tasks.', { tone: 'success' });
    } else if (kind === 'event') {
      const at = (time: string) => new Date(`${v.date}T${time}:00`);
      const start = at(v.time ?? '00:00');
      const end = v.time && v.endTime ? at(v.endTime) : null;
      if (end && end <= start) end.setDate(end.getDate() + 1);
      await useCalendarStore.getState().addEvent({ title: v.title, startAt: start.toISOString(), endAt: end?.toISOString() ?? null, allDay: !v.time, color: 'blue' });
      showToast(`Added to Calendar, ${start.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}.`, { tone: 'success' });
    } else if (isLoan) {
      const person = v.person!.trim();
      const direction = v.moneyType as 'lent' | 'borrowed';
      await useLoansStore.getState().add({ person, direction, amount: v.amount!, date: today, dueDate: v.date, notes: v.title || null, settledAt: null });
      const back = v.date ? `, due ${formatDate(v.date)}` : '';
      showToast(direction === 'lent' ? `Noted: ${person} owes you${back}.` : `Noted: you owe ${person}${back}.`, { tone: 'success' });
    } else if (kind === 'money') {
      await useMoneyStore.getState().addEntry({ amount: v.amount!, type: v.moneyType as 'add' | 'expense', note: v.title || null, date: v.date ?? today });
      showToast(v.moneyType === 'add' ? 'Added to Savings.' : 'Expense recorded.', { tone: 'success' });
    } else if (kind === 'link') {
      // Both fetch a title and picture first or afterwards; there's no need to wait for that here.
      if (isYouTube(v.url!)) void useVideosStore.getState().addVideo({ url: v.url!, kind: /[?&]list=/.test(v.url!) ? 'playlist' : 'video', title: v.title || undefined });
      else void useWebLinksStore.getState().addWebLink(v.url!, v.title || undefined);
      showToast('Saved to Library.', { tone: 'success' });
    } else if (kind === 'note') {
      await useNotesStore.getState().add({ title: v.title, body, links: '[]', pinned: 0 });
      showToast('Note saved.', { tone: 'success' });
    } else {
      await useInboxStore.getState().add({ text: text.trim() });
      showToast('In your Inbox, to sort later.', { tone: 'success' });
    }
    onSaved?.();
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Quick add">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Try "dentist Tuesday 5pm" or "lent Ali 500 until Friday"'}
          aria-label="What to add"
          className="!text-base"
        />
        <div className="grid grid-cols-6 gap-1 rounded-xl bg-background p-1" role="tablist" aria-label="Kind">
          {KINDS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={kind === id}
              onClick={() => setChosenKind(id)}
              className={clsx(
                'flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-medium transition-colors',
                kind === id ? 'bg-surface text-primary shadow-sm' : 'text-muted hover:text-foreground'
              )}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>

        {kind === 'link' ? (
          <Field label="Address">
            <Input value={v.url ?? ''} onChange={(e) => edit({ url: e.target.value || null })} placeholder="https://…" />
          </Field>
        ) : kind === 'inbox' ? (
          <p className="text-xs text-muted">Saved as you typed it. Turn it into a task, event, goal or note from your Inbox.</p>
        ) : (
          <Field label={isLoan ? 'Note (optional)' : kind === 'money' ? 'Note' : 'Title'}>
            <Input value={v.title} onChange={(e) => edit({ title: e.target.value })} />
          </Field>
        )}

        {kind === 'note' && (
          <Field label="Text (optional)">
            <Textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
        )}
        {kind === 'money' && (
          <div className={clsx('grid grid-cols-2 gap-3', !isLoan && 'sm:grid-cols-[1fr_1fr_1.3fr]')}>
            <Field label={`Amount (${currency})`}>
              <Input type="number" min="0" step="any" value={v.amount ?? ''} onChange={(e) => edit({ amount: e.target.value ? Number(e.target.value) : null })} />
            </Field>
            <Field label="Type">
              <Select value={v.moneyType} onChange={(e) => edit({ moneyType: e.target.value as QuickParse['moneyType'] })}>
                <option value="expense">Spent</option>
                <option value="add">Added</option>
                <option value="lent">Lent</option>
                <option value="borrowed">Borrowed</option>
              </Select>
            </Field>
            {isLoan ? (
              <>
                <Field label={v.moneyType === 'lent' ? 'To' : 'From'}>
                  <Input list={KNOWN_PEOPLE} autoComplete="off" value={v.person ?? ''} onChange={(e) => edit({ person: e.target.value })} />
                </Field>
                <Field label="Return date (optional)">
                  <Input type="date" value={v.date ?? ''} onChange={(e) => edit({ date: e.target.value || null })} />
                </Field>
              </>
            ) : (
              <Field label="Date">
                <Input type="date" value={v.date ?? toLocalDateKey(new Date())} onChange={(e) => edit({ date: e.target.value || null })} />
              </Field>
            )}
          </div>
        )}
        {isLoan && v.date && <LoanReminderNote />}
        {isLoan && <KnownPeople />}
        {kind === 'task' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Due">
              <Input type="date" value={v.date ?? ''} onChange={(e) => edit({ date: e.target.value || null })} />
            </Field>
            <Field label="Priority">
              <Select value={v.priority} onChange={(e) => edit({ priority: e.target.value as QuickParse['priority'] })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </Select>
            </Field>
          </div>
        )}
        {kind === 'event' && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.3fr_1fr_1fr]">
            <Field label="Date">
              <Input type="date" value={v.date ?? ''} onChange={(e) => edit({ date: e.target.value || null })} />
            </Field>
            <Field label="Starts">
              <Input type="time" value={v.time ?? ''} onChange={(e) => edit({ time: e.target.value || null })} />
            </Field>
            <Field label="Ends">
              <Input type="time" value={v.endTime ?? ''} onChange={(e) => edit({ endTime: e.target.value || null })} disabled={!v.time} />
            </Field>
          </div>
        )}
        {kind === 'event' && v.date && !v.time && <p className="text-xs text-muted">No start time, so it will be an all-day event.</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!ready || saving}>
            Add
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
