import { type ReactNode, useEffect, useState } from 'react';
import { Check, HandCoins, PiggyBank, Plus, Receipt, RotateCcw } from 'lucide-react';
import clsx from 'clsx';
import {
  payBill,
  useBillsStore,
  useGoalsStore,
  useLoansStore,
  useMoneyStore,
  useSavingTargetsStore,
  useSettingsStore,
  useTargetDepositsStore,
} from '@life-manager/core';
import {
  daysBetweenKeys,
  formatCurrency,
  formatDate,
  monthlyCost,
  parseLocalDate,
  targetProgress,
  toLocalDateKey,
  type Bill,
  type BillCycle,
  type Loan,
  type SavingTarget,
} from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select } from '../components/ui/FormControls';
import { ProgressBar } from '../components/ui/ProgressBar';
import { GoalField, RowActions } from './bits';
import { KNOWN_PEOPLE, KnownPeople, LoanReminderNote } from './loanBits';

const CYCLES: Record<BillCycle, string> = { weekly: 'Every week', monthly: 'Every month', quarterly: 'Every three months', yearly: 'Every year' };
const useMoneyText = () => {
  const currency = useSettingsStore((s) => s.currency);
  return (amount: number) => <span className="private">{formatCurrency(amount, currency)}</span>;
};

/** Saving targets, bills and loans: the part of Savings that looks ahead. */
export function MoneyPlans() {
  const stores = [useSavingTargetsStore(), useTargetDepositsStore(), useBillsStore(), useLoansStore()];
  const money = useMoneyStore();
  useEffect(() => {
    for (const s of stores) if (!s.loaded) void s.fetch();
    if (!money.loaded) void money.fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      <TargetsCard />
      <BillsCard />
      <div className="lg:col-span-2 2xl:col-span-1">
        <LoansCard />
      </div>
    </div>
  );
}

/** `dialogs` is apart from `children`, which an empty card doesn't show. */
function PlanCard({ icon, title, summary, onAdd, addLabel, empty, dialogs, children }: { icon: ReactNode; title: string; summary?: ReactNode; onAdd: () => void; addLabel: string; empty: string | null; dialogs: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-accentMoney">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          {summary && <p className="text-xs text-muted">{summary}</p>}
        </div>
        <Button size="sm" variant="outline" aria-label={addLabel} title={addLabel} onClick={onAdd}>
          <Plus size={14} />
        </Button>
      </div>
      {empty ? <p className="text-sm text-muted">{empty}</p> : <div className="space-y-2">{children}</div>}
      {dialogs}
    </Card>
  );
}

function DialogButtons({ onClose, disabled }: { onClose: () => void; disabled: boolean }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" disabled={disabled}>
        Save
      </Button>
    </div>
  );
}

// --- Saving targets -------------------------------------------------------------------------

function TargetsCard() {
  const { items: targets, remove } = useSavingTargetsStore();
  const deposits = useTargetDepositsStore((s) => s.items);
  const text = useMoneyText();
  const [form, setForm] = useState<{ target: SavingTarget | null } | null>(null);
  const [adding, setAdding] = useState<SavingTarget | null>(null);
  const today = toLocalDateKey(new Date());
  const setAside = targets.reduce((sum, t) => sum + targetProgress(t, deposits, today).saved, 0);
  const month = (key: string) => parseLocalDate(key).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return (
    <PlanCard
      icon={<PiggyBank size={18} />}
      title="Saving targets"
      summary={targets.length > 0 && <>{text(setAside)} set aside</>}
      addLabel="New saving target"
      onAdd={() => setForm({ target: null })}
      empty={targets.length === 0 ? "Pick something to save for and see when you'll get there." : null}
      dialogs={
        <>
          {form && <TargetDialog target={form.target} onClose={() => setForm(null)} />}
          {adding && <DepositDialog target={adding} onClose={() => setAdding(null)} />}
        </>
      }
    >
      {targets.map((t) => {
        const p = targetProgress(t, deposits, today);
        return (
          <div key={t.id} className="rounded-lg bg-background p-3">
            <div className="flex items-center gap-1">
              <p className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</p>
              <Button size="sm" variant="ghost" onClick={() => setAdding(t)}>
                Set aside
              </Button>
              <RowActions name={t.title} onEdit={() => setForm({ target: t })} onRemove={() => void remove(t.id)} />
            </div>
            <ProgressBar value={p.pct} toneClassName="bg-accentMoney" className="my-2" />
            <p className="text-xs text-muted">
              {text(p.saved)} of {text(t.targetAmount)}
              {p.pct >= 100 ? ' · Reached' : p.reachedOn ? ` · At this pace: ${month(p.reachedOn)}` : ''}
            </p>
            {p.neededPerMonth !== null && (
              <p className={clsx('mt-0.5 text-xs', p.reachedOn && p.reachedOn <= t.targetDate! ? 'text-muted' : 'text-amber-500')}>
                {text(Math.ceil(p.neededPerMonth))} a month to make {formatDate(t.targetDate!)}
              </p>
            )}
          </div>
        );
      })}
    </PlanCard>
  );
}

function TargetDialog({ target, onClose }: { target: SavingTarget | null; onClose: () => void }) {
  const { add, update, items } = useSavingTargetsStore();
  const wishlist = useMoneyStore((s) => s.wishlist);
  const [wishlistItemId, setWishlistItemId] = useState(target?.wishlistItemId ?? null);
  const [goalId, setGoalId] = useState(target?.goalId ?? null);
  const [title, setTitle] = useState(target?.title ?? '');
  const [amount, setAmount] = useState(target ? String(target.targetAmount) : '');
  const [targetDate, setTargetDate] = useState(target?.targetDate ?? '');
  const options = wishlist.filter((w) => w.id === wishlistItemId || (w.status === 'planned' && !items.some((t) => t.wishlistItemId === w.id)));
  const ready = !!title.trim() && Number(amount) > 0;
  return (
    <Dialog open onClose={onClose} title={target ? 'Edit saving target' : 'New saving target'}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          const values = { title: title.trim(), targetAmount: Number(amount), wishlistItemId, goalId, targetDate: targetDate || null };
          if (target) await update(target.id, values);
          else await add(values);
          onClose();
        }}
      >
        {options.length > 0 && (
          <Field label="From your wishlist (optional)">
            <Select
              value={wishlistItemId ?? ''}
              onChange={(e) => {
                const item = wishlist.find((w) => w.id === e.target.value);
                setWishlistItemId(item?.id ?? null);
                if (item) setTitle(item.title);
                if (item?.estimatedCost) setAmount(String(item.estimatedCost));
              }}
            >
              <option value="">Something else</option>
              {options.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <GoalField
          value={goalId}
          onChange={(id) => {
            setGoalId(id);
            const goal = useGoalsStore.getState().goals.find((g) => g.id === id);
            if (goal && !title.trim()) setTitle(goal.title);
          }}
        />
        <Field label="Saving for">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount">
            <Input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="By (optional)">
            <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </Field>
        </div>
        <DialogButtons onClose={onClose} disabled={!ready} />
      </form>
    </Dialog>
  );
}

function DepositDialog({ target, onClose }: { target: SavingTarget; onClose: () => void }) {
  const { items, add, remove } = useTargetDepositsStore();
  const text = useMoneyText();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => toLocalDateKey(new Date()));
  const [direction, setDirection] = useState(1);
  const own = items.filter((d) => d.targetId === target.id).sort((a, b) => b.date.localeCompare(a.date));
  const ready = Number(amount) > 0 && !!date;
  return (
    <Dialog open onClose={onClose} title={target.title}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          await add({ targetId: target.id, amount: Number(amount) * direction, date });
          onClose();
        }}
      >
        <p className="text-xs text-muted">This only marks part of your savings for {target.title}. Your total stays the same.</p>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Amount">
            <Input autoFocus type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Type">
            <Select value={direction} onChange={(e) => setDirection(Number(e.target.value))}>
              <option value={1}>Set aside</option>
              <option value={-1}>Take back</option>
            </Select>
          </Field>
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        {own.length > 0 && (
          <div className="max-h-44 space-y-1 overflow-y-auto">
            {own.map((d) => (
              <div key={d.id} className="flex items-center gap-3 rounded-lg bg-background pl-3 text-sm">
                <span className="flex-1 text-muted">{formatDate(d.date)}</span>
                {text(d.amount)}
                <RowActions name="deposit" onRemove={() => void remove(d.id)} />
              </div>
            ))}
          </div>
        )}
        <DialogButtons onClose={onClose} disabled={!ready} />
      </form>
    </Dialog>
  );
}

// --- Bills ----------------------------------------------------------------------------------

function BillsCard() {
  const { items, update, remove } = useBillsStore();
  const text = useMoneyText();
  const [form, setForm] = useState<{ bill: Bill | null } | null>(null);
  const today = toLocalDateKey(new Date());
  const sorted = [...items].sort((a, b) => b.active - a.active || a.nextDate.localeCompare(b.nextDate));
  const monthly = items.filter((b) => b.active).reduce((sum, b) => sum + monthlyCost(b), 0);
  const when = (b: Bill) => {
    const days = daysBetweenKeys(today, b.nextDate);
    return days < 0 ? `${-days} days late` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : days <= 14 ? `in ${days} days` : formatDate(b.nextDate);
  };
  const [paying, setPaying] = useState<Bill | null>(null);
  const pay = async (record: boolean) => {
    if (paying) await payBill(paying, record);
    setPaying(null);
  };
  return (
    <PlanCard
      icon={<Receipt size={18} />}
      title="Subscriptions and bills"
      summary={items.length > 0 && <>{text(monthly)} a month</>}
      addLabel="New bill"
      onAdd={() => setForm({ bill: null })}
      empty={items.length === 0 ? "Add what renews, and be reminded before you're charged." : null}
      dialogs={
        <>
          {form && <BillDialog bill={form.bill} onClose={() => setForm(null)} />}
          {paying && (
            <Dialog open onClose={() => setPaying(null)} title={`Paid ${paying.name}?`}>
              <p className="text-sm text-muted">Record {text(paying.amount)} as an expense too? It would be taken off your savings total.</p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => void pay(false)}>
                  Just mark paid
                </Button>
                <Button onClick={() => void pay(true)}>Paid, record expense</Button>
              </div>
            </Dialog>
          )}
        </>
      }
    >
      {sorted.map((b) => (
        <div key={b.id} className={clsx('flex flex-wrap items-center gap-x-1 rounded-lg bg-background py-2 pl-3 pr-1', !b.active && 'opacity-60')}>
          <div className="min-w-[7rem] flex-1">
            <p className="truncate text-sm font-medium">{b.name}</p>
            <p className={clsx('text-xs', b.active && daysBetweenKeys(today, b.nextDate) <= b.remindDays ? 'text-amber-500' : 'text-muted')}>
              {text(b.amount)} · {b.active ? when(b) : 'stopped'}
            </p>
          </div>
          <span className="flex items-center">
            {b.active ? (
              <Button size="sm" variant="ghost" onClick={() => setPaying(b)}>
                Paid
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => void update(b.id, { active: 1 })}>
                Resume
              </Button>
            )}
            <RowActions name={b.name} onEdit={() => setForm({ bill: b })} onRemove={() => void remove(b.id)} />
          </span>
        </div>
      ))}
    </PlanCard>
  );
}

function BillDialog({ bill, onClose }: { bill: Bill | null; onClose: () => void }) {
  const { add, update } = useBillsStore();
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? String(bill.amount) : '');
  const [cycle, setCycle] = useState<BillCycle>(bill?.cycle ?? 'monthly');
  const [nextDate, setNextDate] = useState(bill?.nextDate ?? toLocalDateKey(new Date()));
  const [remindDays, setRemindDays] = useState(bill?.remindDays ?? 3);
  const [active, setActive] = useState(bill?.active ?? 1);
  const ready = !!name.trim() && Number(amount) > 0 && !!nextDate;
  return (
    <Dialog open onClose={onClose} title={bill ? 'Edit bill' : 'New bill'}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          // Only a new date changes the day it's due on; 28 Feb may really mean "the 31st".
          const anchorDay = bill && bill.nextDate === nextDate ? bill.anchorDay : parseLocalDate(nextDate).getDate();
          const values = { name: name.trim(), amount: Number(amount), cycle, nextDate, anchorDay, remindDays, active };
          if (bill) await update(bill.id, values);
          else await add(values);
          onClose();
        }}
      >
        <div className="grid grid-cols-[1.6fr_1fr] gap-3">
          <Field label="Name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Internet" />
          </Field>
          <Field label="Amount">
            <Input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Repeats">
            <Select value={cycle} onChange={(e) => setCycle(e.target.value as BillCycle)}>
              {Object.entries(CYCLES).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Next charge">
            <Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Remind me">
          <Select value={remindDays} onChange={(e) => setRemindDays(Number(e.target.value))}>
            {[0, 1, 3, 7, 14].map((d) => (
              <option key={d} value={d}>
                {d === 0 ? 'On the day' : d === 1 ? 'The day before' : `${d} days before`}
              </option>
            ))}
          </Select>
        </Field>
        {bill && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!active} onChange={(e) => setActive(e.target.checked ? 0 : 1)} className="h-4 w-4 accent-[rgb(var(--color-primary))]" /> I cancelled this
          </label>
        )}
        <DialogButtons onClose={onClose} disabled={!ready} />
      </form>
    </Dialog>
  );
}

// --- Loans ----------------------------------------------------------------------------------

function LoansCard() {
  const { items, update, remove } = useLoansStore();
  const text = useMoneyText();
  const [form, setForm] = useState<{ loan: Loan | null } | null>(null);
  const today = toLocalDateKey(new Date());
  const open = items.filter((l) => !l.settledAt).sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  const settled = items.filter((l) => l.settledAt);
  const sum = (direction: Loan['direction']) => open.filter((l) => l.direction === direction).reduce((s, l) => s + l.amount, 0);
  const row = (l: Loan) => (
    <div key={l.id} className={clsx('flex flex-wrap items-center rounded-lg bg-background py-2 pl-3 pr-1', l.settledAt && 'opacity-60')}>
      <div className="min-w-[7rem] flex-1">
        <p className="truncate text-sm">
          {l.direction === 'lent' ? (
            <>
              <b className="font-medium">{l.person}</b> owes you {text(l.amount)}
            </>
          ) : (
            <>
              You owe <b className="font-medium">{l.person}</b> {text(l.amount)}
            </>
          )}
        </p>
        <p className={clsx('truncate text-xs', !l.settledAt && l.dueDate && l.dueDate < today ? 'text-red-500' : 'text-muted')}>
          {l.settledAt ? `Settled ${formatDate(l.settledAt)}` : l.dueDate ? `Due ${formatDate(l.dueDate)}` : `Since ${formatDate(l.date)}`}
          {l.notes ? ` · ${l.notes}` : ''}
        </p>
      </div>
      <Button
        size="sm"
        variant="ghost"
        aria-label={l.settledAt ? 'Not settled after all' : 'Settled'}
        title={l.settledAt ? 'Not settled after all' : 'Settled'}
        onClick={() => void update(l.id, { settledAt: l.settledAt ? null : today })}
      >
        {l.settledAt ? <RotateCcw size={14} /> : <Check size={15} />}
      </Button>
      <RowActions name={`loan with ${l.person}`} onEdit={() => setForm({ loan: l })} onRemove={() => void remove(l.id)} />
    </div>
  );
  return (
    <PlanCard
      icon={<HandCoins size={18} />}
      title="Loans"
      summary={
        open.length > 0 && (
          <>
            {text(sum('lent'))} owed to you, {text(sum('borrowed'))} you owe
          </>
        )
      }
      addLabel="New loan"
      onAdd={() => setForm({ loan: null })}
      empty={items.length === 0 ? 'Lent or borrowed something? Note it here.' : null}
      dialogs={form && <LoanDialog loan={form.loan} onClose={() => setForm(null)} />}
    >
      {open.map(row)}
      {settled.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-xs text-muted">Settled ({settled.length})</summary>
          <div className="space-y-2">{settled.map(row)}</div>
        </details>
      )}
    </PlanCard>
  );
}

function LoanDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const { add, update } = useLoansStore();
  const [person, setPerson] = useState(loan?.person ?? '');
  const [direction, setDirection] = useState<Loan['direction']>(loan?.direction ?? 'lent');
  const [amount, setAmount] = useState(loan ? String(loan.amount) : '');
  const [date, setDate] = useState(loan?.date ?? toLocalDateKey(new Date()));
  const [dueDate, setDueDate] = useState(loan?.dueDate ?? '');
  const [notes, setNotes] = useState(loan?.notes ?? '');
  const ready = !!person.trim() && Number(amount) > 0 && !!date;
  return (
    <Dialog open onClose={onClose} title={loan ? 'Edit loan' : 'New loan'}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          const values = { person: person.trim(), direction, amount: Number(amount), date, dueDate: dueDate || null, notes: notes.trim() || null };
          if (loan) await update(loan.id, values);
          else await add({ ...values, settledAt: null });
          onClose();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Person">
            <Input autoFocus list={KNOWN_PEOPLE} autoComplete="off" value={person} onChange={(e) => setPerson(e.target.value)} />
          </Field>
          <Field label="Who owes">
            <Select value={direction} onChange={(e) => setDirection(e.target.value as Loan['direction'])}>
              <option value="lent">They owe me</option>
              <option value="borrowed">I owe them</option>
            </Select>
          </Field>
          <Field label="Amount">
            <Input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Due back (optional)">
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        {dueDate && <LoanReminderNote />}
        <KnownPeople />
        <Field label="Notes (optional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <DialogButtons onClose={onClose} disabled={!ready} />
      </form>
    </Dialog>
  );
}
