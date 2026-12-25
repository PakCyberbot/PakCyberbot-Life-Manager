import { useEffect, useState } from 'react';
import { Brush, FileSpreadsheet } from 'lucide-react';
import { askConfirm, getApi, showToast, useTrashStore } from '@life-manager/core';
import {
  booksTable,
  formatBytes,
  savingsTable,
  tasksTable,
  toCsv,
  toJsonList,
  toLocalDateKey,
  type Book,
  type Goal,
  type ListId,
  type Milestone,
  type SavingsEntry,
  type StoragePart,
  type StorageUse,
  type Task,
} from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Field, Select } from '../ui/FormControls';

const PARTS: Record<StoragePart['id'], { label: string; color: string }> = {
  database: { label: 'Your data', color: 'rgb(var(--color-chart-tasks))' },
  pictures: { label: 'Pictures', color: 'rgb(var(--color-chart-money))' },
  books: { label: 'Book PDFs kept by the app', color: 'rgb(var(--color-chart-health))' },
  backups: { label: 'Backups', color: 'rgb(var(--color-muted))' },
};

/** Used by both apps. */
export function StorageCard() {
  const [use, setUse] = useState<StorageUse | null>(null);
  const [busy, setBusy] = useState(false);
  const { items, fetchTrash, emptyTrash } = useTrashStore();
  const refresh = async () => setUse(await getApi().storage.usage());
  useEffect(() => {
    void refresh();
    void fetchTrash();
  }, [fetchTrash]);

  const total = use?.parts.reduce((sum, p) => sum + p.bytes, 0) ?? 0;
  const cleanUp = async () => {
    const yes = await askConfirm({
      title: 'Clean up deleted items?',
      message: `${items.length > 0 ? `Empties Trash (${items.length} ${items.length === 1 ? 'item' : 'items'}) and removes` : 'Removes'} pictures and PDFs nothing uses any more. This cannot be undone, and older backups may come back without those pictures.`,
      confirmLabel: 'Clean up',
      danger: true,
    });
    if (!yes) return;
    setBusy(true);
    try {
      await emptyTrash();
      await getApi().storage.cleanUp();
      const now = await getApi().storage.usage();
      const freed = total - now.parts.reduce((sum, p) => sum + p.bytes, 0);
      setUse(now);
      showToast(freed > 0 ? `Freed ${formatBytes(freed)}.` : 'Cleaned up.', { tone: 'success' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Storage</CardTitle>
        <span className="text-sm text-muted">{use ? formatBytes(total) : '…'}</span>
      </CardHeader>
      <CardContent className="space-y-3">
        {use && (
          <>
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
              {use.parts
                .filter((p) => p.bytes > 0)
                .map((p) => (
                  <div key={p.id} className="min-w-1" style={{ flexGrow: p.bytes, background: PARTS[p.id].color }} />
                ))}
            </div>
            <ul className="space-y-1 text-sm">
              {use.parts.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PARTS[p.id].color }} />
                  <span className="min-w-0 flex-1">
                    {PARTS[p.id].label}
                    {p.count !== undefined && <span className="text-muted"> ({p.count})</span>}
                  </span>
                  <span className="text-muted">{formatBytes(p.bytes)}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" variant="outline" onClick={() => void cleanUp()} disabled={busy || (items.length === 0 && use.unusedBytes === 0)}>
                <Brush size={14} /> {busy ? 'Cleaning up…' : 'Clean up deleted items'}
              </Button>
              <p className="text-xs text-muted">
                {items.length === 0 && use.unusedBytes === 0
                  ? 'Nothing to clean up.'
                  : [items.length > 0 && `${items.length} in Trash`, use.unusedBytes > 0 && `${formatBytes(use.unusedBytes)} unused`].filter(Boolean).join(' · ')}
              </p>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

async function readList(id: ListId) {
  const { db, settings } = getApi();
  if (id === 'savings') return savingsTable(await db.list<SavingsEntry>('savingsEntries'), (await settings.get('defaultCurrency')) ?? 'USD');
  if (id === 'books') return booksTable(await db.list<Book>('books'));
  return tasksTable(await db.list<Task>('tasks'), await db.list<Goal>('goals'), await db.list<Milestone>('milestones'));
}

/** Used by both apps. */
export function ExportListCard() {
  const [list, setList] = useState<ListId>('savings');
  const save = async (format: 'csv' | 'json') => {
    const table = await readList(list);
    if (table.rows.length === 0) return showToast('That list is empty.');
    const bytes = new TextEncoder().encode(format === 'csv' ? toCsv(table) : toJsonList(table));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const result = await getApi().system.saveFile({ name: `${list}-${toLocalDateKey(new Date())}.${format}`, base64: btoa(binary) });
    if (result.ok) showToast('Saved.', { tone: 'success' });
    else if (!result.cancelled) showToast(result.error ?? 'Could not save the file.', { tone: 'error' });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Export a list</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Field label="List">
          <Select value={list} onChange={(e) => setList(e.target.value as ListId)}>
            <option value="savings">Savings</option>
            <option value="tasks">Tasks</option>
            <option value="books">Books</option>
          </Select>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void save('csv')}>
            <FileSpreadsheet size={14} /> Spreadsheet (CSV)
          </Button>
          <Button size="sm" variant="outline" onClick={() => void save('json')}>
            JSON
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
