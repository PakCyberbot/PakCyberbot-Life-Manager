import { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { askConfirm, showToast, useTrashStore, type TrashItem } from '@life-manager/core';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';

const DAY_MS = 86_400_000;

/** Used by both apps. */
export function TrashCard() {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Trash</CardTitle>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Trash2 size={14} /> Open Trash
        </Button>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted">Anything you delete stays here for 30 days, and can be put back.</p>
      </CardContent>
      <TrashDialog open={open} onClose={() => setOpen(false)} />
    </Card>
  );
}

function TrashDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { items, loading, fetchTrash, restore, deleteForever, emptyTrash } = useTrashStore();
  useEffect(() => {
    if (open) void fetchTrash();
  }, [open, fetchTrash]);

  const putBack = async (item: TrashItem) => {
    await restore(item.table, item.id);
    showToast(`Restored “${item.label.slice(0, 40)}”`, { tone: 'success' });
  };
  const confirmForever = (title: string) =>
    askConfirm({ title, message: 'This cannot be undone.', confirmLabel: 'Delete forever', danger: true });

  return (
    <Dialog open={open} onClose={onClose} title="Trash" className="max-w-lg">
      {items.length === 0 ? (
        <EmptyState icon={<Trash2 size={24} />} title={loading ? 'Looking…' : 'Trash is empty'} />
      ) : (
        <div className="space-y-1.5">
          {items.map((item) => (
            <div key={`${item.table}:${item.id}`} className="flex items-center gap-2 rounded-lg bg-background px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.label}</p>
                <p className="truncate text-xs text-muted">
                  {item.kind}
                  {item.childCount > 0 ? ` and ${item.childCount} inside it` : ''} ·{' '}
                  {Math.max(0, Math.ceil((Date.parse(item.deletedAt) + 30 * DAY_MS - Date.now()) / DAY_MS))} days left
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void putBack(item)}>
                <RotateCcw size={13} /> Restore
              </Button>
              <button
                aria-label={`Delete ${item.label} forever`}
                title="Delete forever"
                onClick={async () => {
                  if (await confirmForever(`Delete “${item.label.slice(0, 40)}” forever?`)) await deleteForever(item.table, item.id);
                }}
                className="shrink-0 rounded-lg p-1.5 text-muted hover:text-red-500"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="flex justify-end pt-2">
            <Button
              size="sm"
              variant="danger"
              onClick={async () => {
                if (await confirmForever(`Delete all ${items.length} items forever?`)) await emptyTrash();
              }}
            >
              Empty Trash
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
