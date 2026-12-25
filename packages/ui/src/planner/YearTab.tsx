import { useEffect, useState } from 'react';
import { BookOpen, CheckSquare, ChevronLeft, ChevronRight, Flame, Share2, Target, Wallet } from 'lucide-react';
import { getApi, showToast, useBooksStore, useDailyLogsStore, useGoalsStore, useHabitsStore, useMoneyStore, useSettingsStore, useTasksStore } from '@life-manager/core';
import { formatCurrency, toLocalDateKey, yearReview, type YearReview } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Switch } from '../components/ui/Switch';

const streakText = (r: YearReview) => (r.bestHabit ? `${r.bestHabit.streak} ${r.bestHabit.unit}s` : '0');

export function YearTab() {
  const now = new Date();
  const [year, setYear] = useState(now.getMonth() === 0 && now.getDate() < 15 ? now.getFullYear() - 1 : now.getFullYear());
  const [withMoney, setWithMoney] = useState(false);
  const goals = useGoalsStore((s) => s.goals);
  const tasks = useTasksStore((s) => s.tasks);
  const { books, loaded, fetchBooks } = useBooksStore();
  const entries = useMoneyStore((s) => s.entries);
  const habits = useHabitsStore((s) => s.items);
  const doneByRef = useDailyLogsStore((s) => s.doneByRef);
  const currency = useSettingsStore((s) => s.currency);
  useEffect(() => {
    if (!loaded) void fetchBooks();
  }, [loaded, fetchBooks]);

  const r = yearReview({ goals, books, tasks, entries, habits, doneByRef }, year, toLocalDateKey(now));
  const stats = [
    { icon: Target, value: String(r.goals.length), label: r.goals.length === 1 ? 'goal finished' : 'goals finished' },
    { icon: BookOpen, value: String(r.books.length), label: r.books.length === 1 ? 'book read' : 'books read' },
    { icon: CheckSquare, value: String(r.tasksDone), label: 'tasks done' },
    { icon: Flame, value: streakText(r), label: r.bestHabit ? `best streak: ${r.bestHabit.title}` : 'best habit streak' },
    { icon: Wallet, value: formatCurrency(r.saved, currency), label: 'net saved', money: true },
  ];

  const share = async () => {
    const shown = stats.filter((s) => withMoney || !s.money);
    const base64 = drawYearCard(r, shown).toDataURL('image/png').split(',')[1];
    const result = await getApi().system.saveFile({ name: `my-${year}.png`, base64 });
    if (result.error) showToast(`Couldn't save the picture: ${result.error}`, { tone: 'error' });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" aria-label="Year before" onClick={() => setYear(year - 1)}>
          <ChevronLeft size={17} />
        </Button>
        <h2 className="w-14 text-center text-lg font-semibold">{year}</h2>
        <Button size="icon" variant="ghost" aria-label="Year after" disabled={year >= now.getFullYear()} onClick={() => setYear(year + 1)}>
          <ChevronRight size={17} />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {stats.map(({ icon: Icon, value, label, money }) => (
          <Card key={label} className="p-4">
            <Icon size={17} className="text-primary" />
            <p className="mt-2 truncate text-xl font-semibold">{money ? <span className="private">{value}</span> : value}</p>
            <p className="text-xs text-muted">{label}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(
          [
            ['Goals finished', r.goals],
            ['Books read', r.books],
          ] as const
        ).map(
          ([title, list]) =>
            list.length > 0 && (
              <Card key={title} className="p-5">
                <h3 className="mb-2 text-sm font-semibold">{title}</h3>
                <ul className="space-y-1.5 text-sm">
                  {list.map((x) => (
                    <li key={x.id}>{x.title}</li>
                  ))}
                </ul>
              </Card>
            )
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={() => void share()}>
          <Share2 size={15} /> Share as picture
        </Button>
        <label className="flex items-center gap-2 text-sm text-muted">
          <Switch checked={withMoney} onChange={setWithMoney} label="Include money saved" /> Include money saved
        </label>
      </div>
    </div>
  );
}

function drawYearCard(r: YearReview, stats: { value: string; label: string }[]): HTMLCanvasElement {
  const css = getComputedStyle(document.documentElement);
  const color = (name: string, alpha = 1) => `rgb(${css.getPropertyValue(`--color-${name}`).trim().split(/[\s,]+/).join(' ')} / ${alpha})`;
  const font = getComputedStyle(document.body).fontFamily;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d')!;
  const text = (value: string, x: number, y: number, size: number, weight: number, fill: string, maxWidth: number) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = fill;
    let shown = value;
    while (shown.length > 1 && ctx.measureText(shown).width > maxWidth) shown = `${shown.replace(/…$/, '').slice(0, -1)}…`;
    ctx.fillText(shown, x, y);
  };
  ctx.fillStyle = color('background');
  ctx.fillRect(0, 0, 1080, 1350);
  const glow = ctx.createLinearGradient(0, 0, 1080, 700);
  glow.addColorStop(0, color('primary', 0.35));
  glow.addColorStop(1, color('primary', 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1350);
  text('My year', 80, 150, 44, 500, color('muted'), 900);
  text(String(r.year), 74, 300, 170, 700, color('foreground'), 900);
  stats.forEach((s, i) => {
    const x = 80 + (i % 2) * 480;
    const y = 450 + Math.floor(i / 2) * 170;
    text(s.value, x, y, 72, 700, color('primary'), 440);
    text(s.label, x, y + 46, 30, 400, color('muted'), 440);
  });
  let y = 450 + Math.ceil(stats.length / 2) * 170 + 40;
  const highlights = [...r.goals, ...r.books].slice(0, Math.floor((1290 - y) / 56) - 1);
  if (highlights.length > 0) {
    text('Highlights', 80, y, 34, 600, color('foreground'), 900);
    for (const h of highlights) text(h.title, 80, (y += 56), 34, 400, color('foreground', 0.85), 920);
  }
  return canvas;
}
