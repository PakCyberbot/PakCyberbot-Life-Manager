import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import clsx from 'clsx';
import { useMoneyStore } from '@life-manager/core';
import { toLocalDateKey, type SavingsEntry, type SavingsEntryType } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field, Input } from '../ui/FormControls';

/** Adds or edits a savings entry, on both apps. Mount it only while open, so its date is today's. */
export function EntryDialog({ entry, onClose }: { entry?: SavingsEntry | null; onClose: () => void }) {
  const { addEntry, updateEntry } = useMoneyStore();
  const [amount, setAmount] = useState(entry ? String(entry.amount) : '');
  const [type, setType] = useState<SavingsEntryType>(entry?.type ?? 'add');
  const [date, setDate] = useState(entry ? entry.date.slice(0, 10) : toLocalDateKey(new Date()));
  const [note, setNote] = useState(entry?.note ?? '');
  const valid = Number(amount) > 0 && !!date;

  const submit = async () => {
    if (!valid) return;
    const fields = { amount: Number(amount), type, date, note: note.trim() || null };
    if (entry) await updateEntry(entry.id, fields);
    else await addEntry(fields);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={entry ? 'Edit entry' : 'Add to savings or log an expense'}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="inline-flex w-full items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
          {(['add', 'expense'] as SavingsEntryType[]).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(t)}
              className={clsx(
                'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                type === t ? 'bg-surface text-accentMoney shadow-sm' : 'text-muted hover:text-foreground'
              )}
            >
              {t === 'add' ? <Plus size={14} /> : <Minus size={14} />}
              {t === 'add' ? 'Add amount' : 'Expense'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount">
            <Input type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus />
          </Field>
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Salary, groceries" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid}>
            {entry ? 'Save' : type === 'add' ? 'Add' : 'Log expense'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
