import { type ReactNode, useEffect, useRef } from 'react';
import { ChevronLeft, Pencil, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useAreasStore, useGoalsStore } from '@life-manager/core';
import { addDaysKey, mondayOf, parseLocalDate, toLocalDateKey } from '@life-manager/shared';
import { eventColor, EVENT_COLORS } from '../components/calendar/eventColors';
import { Field, Select } from '../components/ui/FormControls';

/** A screen that works in both apps: the phone passes onBack and gets its compact header. */
export function Page({ title, subtitle, action, onBack, children }: { title: string; subtitle?: string; action?: ReactNode; onBack?: () => void; children: ReactNode }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        {onBack && (
          <button onClick={onBack} aria-label="Back" className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted active:bg-surface">
            <ChevronLeft size={20} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className={clsx('font-semibold tracking-tight', onBack ? 'text-xl' : 'text-2xl')}>{title}</h1>
          {subtitle && !onBack && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={clsx(
            '-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
            value === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted hover:text-foreground'
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function RowActions({ name, onEdit, onRemove }: { name: string; onEdit?: () => void; onRemove: () => void }) {
  return (
    <span className="row-actions flex shrink-0">
      {onEdit && (
        <button onClick={onEdit} aria-label={`Edit ${name}`} title="Edit" className="rounded-lg p-2 text-muted hover:text-foreground">
          <Pencil size={14} />
        </button>
      )}
      <button onClick={onRemove} aria-label={`Delete ${name}`} title="Delete" className="rounded-lg p-2 text-muted hover:text-red-500">
        <Trash2 size={14} />
      </button>
    </span>
  );
}

export function ColorField({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <Field label="Colour">
      <div className="flex flex-wrap gap-2">
        {EVENT_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => onChange(c.value)}
            aria-label={c.value}
            aria-pressed={value === c.value}
            className={clsx('h-7 w-7 rounded-full', c.className, value === c.value && 'ring-2 ring-primary ring-offset-2 ring-offset-surface')}
          />
        ))}
      </div>
    </Field>
  );
}

/** Hidden until the user has areas, so forms stay short for people who don't use them. */
export function AreaField({ value, onChange }: { value: string | null | undefined; onChange: (id: string | null) => void }) {
  const { items, loaded, fetch } = useAreasStore();
  useEffect(() => {
    if (!loaded) void fetch();
  }, [loaded, fetch]);
  if (items.length === 0) return null;
  return (
    <Field label="Life area">
      <Select value={items.some((a) => a.id === value) ? value! : ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">None</option>
        {items.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function GoalField({ value, onChange }: { value: string | null | undefined; onChange: (id: string | null) => void }) {
  const { goals, loaded, fetchGoals } = useGoalsStore();
  useEffect(() => {
    if (!loaded) void fetchGoals();
  }, [loaded, fetchGoals]);
  return (
    <Field label="Goal (optional)">
      <Select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">None</option>
        {goals
          .filter((g) => g.status === 'active' || g.id === value)
          .map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
      </Select>
    </Field>
  );
}

/** A year of days, weeks as columns. Newest on the right, and scrolled to it. */
export function YearHeatmap({ done, color, label }: { done: ReadonlySet<string>; color: string; label: string }) {
  const today = toLocalDateKey(new Date());
  const first = addDaysKey(mondayOf(today), -52 * 7);
  const weeks = Array.from({ length: 53 }, (_, w) => addDaysKey(first, w * 7));
  const count = [...done].filter((d) => d >= first && d <= today).length;
  return (
    <div>
      <div className="flex flex-row-reverse overflow-x-auto pb-1" role="img" aria-label={`${label}: ${count} days in the last year`}>
        <div className="flex gap-[3px]">
          {weeks.map((week, w) => {
            const month = parseLocalDate(week);
            const showMonth = w === 0 ? month.getDate() <= 14 : month.getMonth() !== parseLocalDate(weeks[w - 1]).getMonth();
            return (
              <div key={week} className="w-[11px] shrink-0">
                <p className="h-4 whitespace-nowrap text-[10px] text-muted">{showMonth && w < 51 ? month.toLocaleDateString(undefined, { month: 'short' }) : ''}</p>
                <div className="space-y-[3px]">
                  {Array.from({ length: 7 }, (_, d) => {
                    const key = addDaysKey(week, d);
                    if (key > today) return <div key={key} className="h-[11px]" />;
                    return (
                      <div
                        key={key}
                        title={`${parseLocalDate(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${done.has(key) ? 'done' : 'not done'}`}
                        className={clsx('h-[11px] rounded-[3px]', done.has(key) ? eventColor(color).className : 'bg-border/70')}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted">{count} days in the last year</p>
    </div>
  );
}

/** Collects changes while someone types and saves them shortly after, or at once when the form goes
 * away or the window loses focus. */
export function useSaveSoon<T extends object>(save: (patch: Partial<T>) => unknown): (patch: Partial<T>) => void {
  const pending = useRef<{ patch: Partial<T>; timer: ReturnType<typeof setTimeout> } | null>(null);
  const latest = useRef(save);
  latest.current = save;
  const flush = useRef(() => {
    if (!pending.current) return;
    clearTimeout(pending.current.timer);
    const { patch } = pending.current;
    pending.current = null;
    void latest.current(patch);
  }).current;
  useEffect(() => {
    window.addEventListener('blur', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('blur', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', flush);
      flush();
    };
  }, [flush]);
  return (patch) => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { patch: { ...pending.current?.patch, ...patch }, timer: setTimeout(flush, 600) };
  };
}
