import { useMemo } from 'react';
import { useHealthStore, useMoneyStore, useSettingsStore, useTasksStore } from '@life-manager/core';
import {
  formatCurrency,
  parseLocalDate,
  savingsOverTime,
  spendingByMonth,
  tasksFinishedByWeek,
  weightTrend,
  type ToggleableSectionId,
} from '@life-manager/shared';
import { Card, CardContent, CardHeader, CardTitle } from './Card';
import { TrendChart } from './TrendChart';

const month = (d: string) => parseLocalDate(d).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
const day = (d: string) => parseLocalDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Each expects its store to be loaded by the screen showing it, and returns null without enough
// data to draw something honest.

export function useSavingsChart() {
  const entries = useMoneyStore((s) => s.entries);
  const currency = useSettingsStore((s) => s.currency);
  const points = useMemo(() => savingsOverTime(entries, new Date()), [entries]);
  return points.length < 2 ? null : (
    <TrendChart points={points} kind="line" tone="money" label="Savings over time" formatValue={(v) => formatCurrency(v, currency)} formatDate={month} sensitive />
  );
}

export function useSpendingChart() {
  const entries = useMoneyStore((s) => s.entries);
  const currency = useSettingsStore((s) => s.currency);
  const points = useMemo(() => spendingByMonth(entries, new Date()), [entries]);
  return points.every((p) => p.value === 0) ? null : (
    <TrendChart points={points} kind="bar" tone="money" label="Spending by month" formatValue={(v) => formatCurrency(v, currency)} formatDate={month} sensitive />
  );
}

export function useTasksChart() {
  const tasks = useTasksStore((s) => s.tasks);
  const points = useMemo(() => tasksFinishedByWeek(tasks, new Date()), [tasks]);
  return points.every((p) => p.value === 0) ? null : (
    <TrendChart
      points={points}
      kind="bar"
      tone="tasks"
      label="Tasks finished per week"
      wholeNumbers
      formatValue={(v) => `${v} ${v === 1 ? 'task' : 'tasks'}`}
      formatDate={(d) => day(d)}
    />
  );
}

export function useWeightChart() {
  const metrics = useHealthStore((s) => s.metrics);
  const { points, unit } = useMemo(() => weightTrend(metrics), [metrics]);
  return points.length < 2 ? null : (
    <TrendChart points={points} kind="line" tone="health" label="Weight" formatValue={(v) => `${v} ${unit}`} formatDate={day} sensitive />
  );
}

/** The dashboard's "Trends" card: whichever charts have something to show. */
export function useTrendsCard() {
  const savings = useSavingsChart();
  const spending = useSpendingChart();
  const tasks = useTasksChart();
  const weight = useWeightChart();
  const enabled = useSettingsStore((s) => s.enabledSections);
  const charts = (
    [
      ['money', 'Savings', savings],
      ['money', 'Spending by month', spending],
      ['goals', 'Tasks finished per week', tasks],
      ['health', 'Weight', weight],
    ] as [ToggleableSectionId, string, JSX.Element | null][]
  ).filter(([section, , chart]) => chart && enabled[section] !== false);
  if (charts.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Trends</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        {charts.map(([, title, chart]) => (
          <div key={title} className="min-w-0">
            <p className="mb-1 text-xs text-muted">{title}</p>
            {chart}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
