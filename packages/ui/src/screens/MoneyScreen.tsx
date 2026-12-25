import { useEffect, useMemo, useState } from 'react';
import { Gift, Pencil, Plane, Plus, Repeat, ShoppingBag, TrendingUp, Trash2, Wallet } from 'lucide-react';
import { computeTotalSavings, useMoneyStore, useSettingsStore } from '@life-manager/core';
import {
  formatCurrency,
  formatDate,
  isSameMonth,
  parseLocalDate,
  type SavingsEntry,
  type WishlistCategory,
  type WishlistItem,
  type WishlistPriority,
  type WishlistStatus,
} from '@life-manager/shared';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../components/ui/FormControls';
import { MoneyPlans } from '../planner/MoneyPlans';
import { EntryDialog } from '../components/money/EntryDialog';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { useSavingsChart, useSpendingChart } from '../components/ui/Charts';
import clsx from 'clsx';

const CATEGORY_META: Record<WishlistCategory, { label: string; icon: typeof ShoppingBag }> = {
  purchase: { label: 'Purchase', icon: ShoppingBag },
  trip: { label: 'Trip', icon: Plane },
  subscription: { label: 'Subscription', icon: Repeat },
  investment: { label: 'Investment', icon: TrendingUp },
  other: { label: 'Other', icon: Gift },
};

export function MoneyScreen() {
  const { entries, wishlist, fetchAll, removeEntry, setWishlistStatus, removeWishlistItem, loaded } = useMoneyStore();
  const { currency: defaultCurrency, loaded: settingsLoaded, load: loadSettings } = useSettingsStore();
  /** Open for a new entry (null) or an existing one. */
  const [entryForm, setEntryForm] = useState<{ entry: SavingsEntry | null } | null>(null);
  const [wishlistDialogOpen, setWishlistDialogOpen] = useState(false);
  const [editingWishlistItem, setEditingWishlistItem] = useState<WishlistItem | null>(null);

  useEffect(() => {
    if (!loaded) fetchAll();
    if (!settingsLoaded) loadSettings();
  }, [loaded, fetchAll, settingsLoaded, loadSettings]);

  const today = new Date();
  const total = useMemo(() => computeTotalSavings(entries), [entries]);
  const monthEntries = useMemo(() => entries.filter((e) => isSameMonth(e.date, today)), [entries]);
  const addedThisMonth = useMemo(
    () => monthEntries.filter((e) => e.type === 'add').reduce((s, e) => s + e.amount, 0),
    [monthEntries]
  );
  const spentThisMonth = useMemo(
    () => monthEntries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0),
    [monthEntries]
  );
  const activeWishlist = wishlist.filter((w) => w.status === 'planned');
  const wishlistTotal = activeWishlist.reduce((s, w) => s + (w.estimatedCost ?? 0), 0);
  // Split into two sections, needs first — same "group by a field, render each as its own
  // subsection" pattern the Dashboard's categorized Blog Updates list already uses.
  const needs = useMemo(() => wishlist.filter((w) => w.priority === 'need'), [wishlist]);
  const wants = useMemo(() => wishlist.filter((w) => w.priority === 'want'), [wishlist]);

  const savingsChart = useSavingsChart();
  const spendingChart = useSpendingChart();

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Savings</h1>
          <p className="mt-1 text-sm text-muted">Your personal total, and what you're saving toward.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setWishlistDialogOpen(true)}>
            <Plus size={14} /> Wishlist item
          </Button>
          <Button size="sm" onClick={() => setEntryForm({ entry: null })}>
            <Plus size={14} /> Add / Expense
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-5">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Wallet size={13} /> Total savings
          </p>
          <p className="mt-1 text-2xl font-semibold"><span className="private">{formatCurrency(total, defaultCurrency)}</span></p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-muted">Added this month</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-500"><span className="private">{formatCurrency(addedThisMonth, defaultCurrency)}</span></p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-muted">Spent this month</p>
          <p className="mt-1 text-2xl font-semibold text-red-500"><span className="private">{formatCurrency(spentThisMonth, defaultCurrency)}</span></p>
        </Card>
      </div>

      {(savingsChart || spendingChart) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {savingsChart && (
            <Card className="p-5">
              <p className="mb-2 text-sm font-semibold">Savings over time</p>
              {savingsChart}
            </Card>
          )}
          {spendingChart && (
            <Card className="p-5">
              <p className="mb-2 text-sm font-semibold">Spending by month</p>
              {spendingChart}
            </Card>
          )}
        </div>
      )}

      <MoneyPlans />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <HistoryCard entries={entries} currency={defaultCurrency} onEdit={(entry) => setEntryForm({ entry })} onRemove={removeEntry} />

        <Card>
          <CardHeader>
            <CardTitle>Wishlist</CardTitle>
            <Badge tone="money">
              <span>
                {activeWishlist.length} planned · <span className="private">{formatCurrency(wishlistTotal, defaultCurrency)}</span>
              </span>
            </Badge>
          </CardHeader>
          <CardContent>
            {wishlist.length === 0 ? (
              <EmptyState
                icon={<Gift size={24} />}
                title="Nothing on the wishlist yet"
                description="A purchase, a trip, a subscription, an investment plan — anything you're saving toward."
                action={
                  <Button size="sm" onClick={() => setWishlistDialogOpen(true)}>
                    <Plus size={14} /> Wishlist item
                  </Button>
                }
              />
            ) : (
              <div className="space-y-4">
                {(
                  [
                    ['Needs', needs],
                    ['Wants', wants],
                  ] as const
                ).map(([label, items]) =>
                  items.length === 0 ? null : (
                    <div key={label}>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                        {label} <span className="font-normal normal-case">({items.length})</span>
                      </p>
                      <div className="space-y-1.5">
                        {items.map((w) => (
                          <WishlistRow
                            key={w.id}
                            item={w}
                            defaultCurrency={defaultCurrency}
                            onStatusChange={(status) => setWishlistStatus(w.id, status)}
                            onEdit={() => setEditingWishlistItem(w)}
                            onRemove={() => removeWishlistItem(w.id)}
                          />
                        ))}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {entryForm && <EntryDialog entry={entryForm.entry} onClose={() => setEntryForm(null)} />}
      <NewWishlistDialog open={wishlistDialogOpen} onClose={() => setWishlistDialogOpen(false)} />
      {editingWishlistItem && (
        <EditWishlistDialog item={editingWishlistItem} onClose={() => setEditingWishlistItem(null)} />
      )}
    </div>
  );
}

const HISTORY_PREVIEW = 12;

/** Every entry, newest first: a short list until you ask for all, or search, or pick a month. */
function HistoryCard({
  entries,
  currency,
  onEdit,
  onRemove,
}: {
  entries: SavingsEntry[];
  currency: string;
  onEdit: (e: SavingsEntry) => void;
  onRemove: (id: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [month, setMonth] = useState('all');
  const [query, setQuery] = useState('');

  const months = useMemo(() => [...new Set(entries.map((e) => e.date.slice(0, 7)))].sort().reverse(), [entries]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => (month === 'all' || e.date.startsWith(month)) && (!q || (e.note ?? '').toLowerCase().includes(q) || String(e.amount).includes(q)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [entries, month, query]);
  const filtered = month !== 'all' || query.trim() !== '';
  const shown = showAll || filtered ? found : found.slice(0, HISTORY_PREVIEW);

  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
        {filtered && <span className="text-xs text-muted">Net <span className="private">{formatCurrency(computeTotalSavings(found), currency)}</span></span>}
      </CardHeader>
      <CardContent className="space-y-1.5">
        {entries.length > 0 && (
          <div className="mb-2 flex gap-2">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes or amounts" aria-label="Search history" className="h-8 !py-1 !text-xs" />
            <div className="w-36 shrink-0">
              <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" className="h-8 !py-1 !text-xs">
                <option value="all">All months</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {parseLocalDate(`${m}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}
        {entries.length === 0 ? (
          <p className="text-sm text-muted">Nothing logged yet — add your first amount.</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted">Nothing matches.</p>
        ) : (
          shown.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-2 rounded-lg px-1 py-1.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{e.note || (e.type === 'add' ? 'Added' : 'Expense')}</p>
                <p className="text-xs text-muted">{formatDate(e.date)}</p>
              </div>
              <span className={e.type === 'expense' ? 'font-medium text-red-500' : 'font-medium text-emerald-500'}>
                {e.type === 'expense' ? '-' : '+'}
                <span className="private">{formatCurrency(e.amount, currency)}</span>
              </span>
              <button onClick={() => onEdit(e)} title="Edit" className="text-muted hover:text-foreground">
                <Pencil size={13} />
              </button>
              <button onClick={() => onRemove(e.id)} title="Delete" className="text-muted hover:text-red-500">
                <Trash2 size={13} />
              </button>
            </div>
          ))
        )}
        {!filtered && found.length > HISTORY_PREVIEW && (
          <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show less' : `Show all ${found.length}`}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** One wishlist item row — extracted since it's now rendered under both the Needs and Wants
 * subsections rather than one flat list. */
function WishlistRow({
  item: w,
  defaultCurrency,
  onStatusChange,
  onEdit,
  onRemove,
}: {
  item: WishlistItem;
  defaultCurrency: string;
  onStatusChange: (status: WishlistStatus) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { label, icon: Icon } = CATEGORY_META[w.category] ?? CATEGORY_META.other;
  return (
    <div
      className={clsx('flex items-center gap-3 rounded-lg bg-background px-3 py-2.5', w.status !== 'planned' && 'opacity-60')}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accentMoney/10 text-accentMoney">
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={clsx('truncate text-sm font-medium', w.status === 'done' && 'line-through')}>{w.title}</p>
        <p className="truncate text-xs text-muted">
          {label}
          {w.estimatedCost != null && <> · <span className="private">{formatCurrency(w.estimatedCost, defaultCurrency)}</span></>}
          {w.notes ? ` · ${w.notes}` : ''}
        </p>
      </div>
      <div className="w-28 shrink-0">
        <Select value={w.status} onChange={(e) => onStatusChange(e.target.value as WishlistStatus)} className="h-7 !py-1 !text-xs">
          <option value="planned">Planned</option>
          <option value="done">Done</option>
          <option value="cancelled">Cancelled</option>
        </Select>
      </div>
      <button aria-label="Edit" title="Edit" onClick={onEdit} className="shrink-0 text-muted hover:text-foreground">
        <Pencil size={13} />
      </button>
      <button aria-label="Delete" title="Delete" onClick={onRemove} className="shrink-0 text-muted hover:text-red-500">
        <Trash2 size={13} />
      </button>
    </div>
  );
}

function NeedWantToggle({ value, onChange }: { value: WishlistPriority; onChange: (p: WishlistPriority) => void }) {
  return (
    <div className="inline-flex w-full items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
      {(['need', 'want'] as WishlistPriority[]).map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          className={clsx(
            'flex-1 rounded-md px-3 py-1.5 text-sm font-medium capitalize transition-colors',
            value === p ? 'bg-surface text-accentMoney shadow-sm' : 'text-muted hover:text-foreground'
          )}
        >
          {p}
        </button>
      ))}
    </div>
  );
}

function NewWishlistDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addWishlistItem } = useMoneyStore();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<WishlistCategory>('purchase');
  const [priority, setPriority] = useState<WishlistPriority>('want');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [notes, setNotes] = useState('');

  const submit = async () => {
    if (!title.trim()) return;
    await addWishlistItem({
      title: title.trim(),
      category,
      priority,
      estimatedCost: estimatedCost ? Number(estimatedCost) : null,
      notes: notes.trim() || null,
    });
    setTitle('');
    setEstimatedCost('');
    setNotes('');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="New wishlist item">
      <div className="space-y-3">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. New laptop, Japan trip" autoFocus />
        </Field>
        <Field label="Need or want?">
          <NeedWantToggle value={priority} onChange={setPriority} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as WishlistCategory)}>
              <option value="purchase">Purchase</option>
              <option value="trip">Trip</option>
              <option value="subscription">Subscription</option>
              <option value="investment">Investment</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Estimated cost (optional)">
            <Input type="number" min={0} step="0.01" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <p className="text-xs text-muted">
          Marking this "Done" later will log an expense for the cost above and deduct it from your total
          savings automatically.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!title.trim()}>
            Add to wishlist
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function EditWishlistDialog({ item, onClose }: { item: WishlistItem; onClose: () => void }) {
  const { editWishlistItem } = useMoneyStore();
  const [title, setTitle] = useState(item.title);
  const [category, setCategory] = useState<WishlistCategory>(item.category);
  const [priority, setPriority] = useState<WishlistPriority>(item.priority);
  const [estimatedCost, setEstimatedCost] = useState(item.estimatedCost != null ? String(item.estimatedCost) : '');
  const [notes, setNotes] = useState(item.notes ?? '');

  const submit = async () => {
    if (!title.trim()) return;
    await editWishlistItem(item.id, {
      title: title.trim(),
      category,
      priority,
      estimatedCost: estimatedCost ? Number(estimatedCost) : null,
      notes: notes.trim() || null,
    });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Edit wishlist item">
      <div className="space-y-3">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
        <Field label="Need or want?">
          <NeedWantToggle value={priority} onChange={setPriority} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as WishlistCategory)}>
              <option value="purchase">Purchase</option>
              <option value="trip">Trip</option>
              <option value="subscription">Subscription</option>
              <option value="investment">Investment</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label={item.status === 'done' ? 'Actual cost' : 'Estimated cost'}>
            <Input type="number" min={0} step="0.01" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {item.status === 'done' && item.purchaseEntryId && (
          <p className="text-xs text-muted">
            Already marked done — changing the cost updates the linked savings transaction to match.
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!title.trim()}>
            Save changes
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
