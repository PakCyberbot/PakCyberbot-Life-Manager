import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useGoalsStore, useMilestonesStore } from '@life-manager/core';
import { addDaysKey, buildTimeline, formatDate, monthTicks, parseLocalDate, placeOnTimeline, toLocalDateKey } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { useRemembered } from '../lib/useRemembered';

const SPANS = { quarter: { label: '3 months', days: 91 }, year: { label: 'Year', days: 365 }, all: { label: 'Everything', days: 0 } } as const;
type Span = keyof typeof SPANS;
const pct = (n: number) => `${n * 100}%`;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Goals as bars and their milestones as diamonds, against the calendar. */
export function GoalTimeline({ onOpenGoal }: { onOpenGoal: (goalId: string) => void }) {
  const goals = useGoalsStore((s) => s.goals);
  const byGoal = useMilestonesStore((s) => s.byGoalId);
  const [span, setSpan] = useRemembered<Span>('goalTimelineSpan', 'year', ['quarter', 'year', 'all']);
  const [page, setPage] = useState(0);
  const today = toLocalDateKey(new Date());
  const rows = useMemo(() => buildTimeline(goals, Object.values(byGoal).flat(), today), [goals, byGoal, today]);

  let from: string;
  let to: string;
  if (span === 'all') {
    const dates = [today, ...rows.flatMap((r) => [r.start, r.end, ...r.marks.map((m) => m.date)])].sort();
    from = addDaysKey(dates[0], -7);
    to = addDaysKey(dates[dates.length - 1], 14);
  } else {
    const days = SPANS[span].days;
    from = addDaysKey(today, Math.round((page - 0.25) * days));
    to = addDaysKey(from, days);
  }
  const at = (date: string) => placeOnTimeline(date, from, to);
  const inside = (date: string) => date >= from && date <= to;
  const shown = rows.filter((r) => (r.start <= to && r.end >= from) || r.marks.some((m) => inside(m.date)));
  const ticks = monthTicks(from, to);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg border border-border p-0.5">
          {(Object.keys(SPANS) as Span[]).map((id) => (
            <button
              key={id}
              aria-pressed={span === id}
              onClick={() => {
                setSpan(id);
                setPage(0);
              }}
              className={clsx('rounded-md px-3 py-1 text-xs font-medium', span === id ? 'bg-surface text-foreground' : 'text-muted hover:text-foreground')}
            >
              {SPANS[id].label}
            </button>
          ))}
        </div>
        {span !== 'all' && (
          <>
            <Button size="sm" variant="ghost" title="Earlier" onClick={() => setPage(page - 0.5)}>
              <ChevronLeft size={16} />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPage(0)}>
              Today
            </Button>
            <Button size="sm" variant="ghost" title="Later" onClick={() => setPage(page + 0.5)}>
              <ChevronRight size={16} />
            </Button>
          </>
        )}
        <span className="ml-auto text-xs text-muted">
          {formatDate(from)} – {formatDate(to)}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex border-b border-border">
          <div className="w-52 shrink-0 border-r border-border" />
          <div className="relative h-8 flex-1">
            {ticks.map((t) => (
              <span key={t} className="absolute top-2 whitespace-nowrap pl-1.5 text-[11px] text-muted" style={{ left: pct(at(t)) }}>
                {at(t) < 0.96 && parseLocalDate(t).toLocaleDateString(undefined, t.slice(5, 7) === '01' ? { month: 'short', year: 'numeric' } : { month: 'short' })}
              </span>
            ))}
          </div>
        </div>
        {shown.map((r) => {
          const left = clamp(at(r.start));
          const right = clamp(at(r.end));
          const done = r.goal.status === 'completed';
          return (
            <div key={r.goal.id} data-goal={r.goal.id} className="flex border-b border-border last:border-0 hover:bg-background/50">
              <button onClick={() => onOpenGoal(r.goal.id)} className="w-52 shrink-0 border-r border-border px-3 py-2 text-left">
                <span className="block truncate text-sm font-medium">{r.goal.title}</span>
                <span className={clsx('block truncate text-[11px]', r.late ? 'text-red-500' : 'text-muted')}>
                  {done ? 'Finished' : r.open ? 'No target date' : `${r.late ? 'Was due' : 'Due'} ${formatDate(r.end)}`}
                  {!done && ` · ${r.goal.progressPct}%`}
                  {r.goal.status === 'paused' && ' · paused'}
                </span>
              </button>
              <div className="relative flex-1">
                {ticks.map((t) => (
                  <span key={t} className="absolute inset-y-0 w-px bg-border/60" style={{ left: pct(at(t)) }} />
                ))}
                {inside(today) && <span className="absolute inset-y-0 w-0.5 bg-primary/70" style={{ left: pct(at(today)) }} />}
                {right > left && (
                  <button
                    onClick={() => onOpenGoal(r.goal.id)}
                    title={`${r.goal.title}: ${formatDate(r.start)} – ${r.open ? 'no target date' : formatDate(r.end)}, ${r.goal.progressPct}% done`}
                    className={clsx('absolute top-1/2 h-4 min-w-1 -translate-y-1/2 overflow-hidden rounded', done ? 'bg-emerald-500/25' : 'bg-accentGoals/20', r.goal.status === 'paused' && 'opacity-50')}
                    style={{ left: pct(left), width: pct(right - left), maskImage: r.open ? 'linear-gradient(to right, black 60%, transparent)' : undefined }}
                  >
                    <span
                      className={clsx('absolute inset-y-0 left-0', done ? 'bg-emerald-500' : 'bg-accentGoals')}
                      style={{ width: pct(done ? 1 : clamp((at(r.start) + (at(r.end) - at(r.start)) * (r.goal.progressPct / 100) - left) / (right - left))) }}
                    />
                  </button>
                )}
                {r.marks.filter((m) => inside(m.date)).map((m) => (
                  <button
                    key={m.milestone.id}
                    onClick={() => onOpenGoal(r.goal.id)}
                    title={`${m.milestone.title}: ${formatDate(m.date)}${m.milestone.completed ? ', done' : m.late ? ', late' : ''}`}
                    className="absolute top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                    style={{ left: pct(at(m.date)) }}
                  >
                    <span
                      className={clsx(
                        'h-3 w-3 rotate-45 rounded-[2px] border-2 ring-2 ring-surface',
                        m.milestone.completed ? 'border-emerald-500 bg-emerald-500' : m.late ? 'border-red-500 bg-surface' : 'border-foreground bg-surface'
                      )}
                    />
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        {shown.length === 0 && <p className="p-6 text-center text-sm text-muted">{rows.length === 0 ? 'No goals yet.' : 'Nothing in these dates.'}</p>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        <Key className="border-foreground bg-surface">Milestone</Key>
        <Key className="border-emerald-500 bg-emerald-500">Done</Key>
        <Key className="border-red-500 bg-surface">Late</Key>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-primary" /> Today
        </span>
      </div>
    </div>
  );
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={clsx('h-2.5 w-2.5 rotate-45 rounded-[2px] border-2', className)} /> {children}
    </span>
  );
}
