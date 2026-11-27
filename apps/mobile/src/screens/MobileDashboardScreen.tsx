import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, LayoutList, Newspaper, Quote as QuoteIcon, RefreshCw, Shuffle, Watch } from 'lucide-react';
import {
  getApi,
  useCalendarStore,
  useGoalsStore,
  useMoneyStore,
  useNewsStore,
  useQuotesStore,
  useSettingsStore,
  useTaskSlotLinksStore,
  useTasksStore,
  useTimeTableStore,
  useUiFocusStore,
  computeTotalSavings,
  pickRandomQuote,
} from '@life-manager/core';
import { DAY_NAMES, formatCurrency, formatDate, isSameMonth, type NewsItem } from '@life-manager/shared';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  ProgressBar,
  TimeTableClock,
  LiveRotatingClock,
  QuoteText,
  Button,
  EmptyState,
} from '@life-manager/ui';
import type { MobileScreenId } from '../navigation';
import clsx from 'clsx';

const greetingFor = (hour: number) => {
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};

// Same data Dashboard shows on desktop (goals, events, savings, quotes),
// plus today's Time Table rendered as the Clock view instead of a plain
// list — per the user's own ask for mobile's dashboard.
export function MobileDashboardScreen({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { goals, fetchGoals, loaded: goalsLoaded } = useGoalsStore();
  const { events, fetchEvents, loaded: eventsLoaded } = useCalendarStore();
  const { entries: savingsEntries, fetchAll: fetchMoney, loaded: moneyLoaded } = useMoneyStore();
  const { quotes, fetchQuotes, loaded: quotesLoaded } = useQuotesStore();
  const {
    currency,
    clockStyle,
    clockTimeFormat,
    dashboardTimeTableView,
    setDashboardTimeTableView,
    loaded: settingsLoaded,
    load: loadSettings,
  } = useSettingsStore();
  const { schedules, slots, activeTableId, fetchAll: fetchTimeTable, loaded: timeTableLoaded } = useTimeTableStore();
  const { tasks, loaded: tasksLoaded, fetchTasks } = useTasksStore();
  const { links: taskSlotLinks, loaded: taskSlotLinksLoaded, fetchLinks: fetchTaskSlotLinks } = useTaskSlotLinksStore();
  const {
    categories: newsCategories,
    itemsByCategory,
    loadingByCategory: newsLoadingByCategory,
    fetchCategories: fetchNewsCategories,
    fetchCachedItems,
    refreshAll: refreshAllNews,
    loaded: newsLoaded,
  } = useNewsStore();
  const [quoteIndex, setQuoteIndex] = useState(0);

  useEffect(() => {
    if (!goalsLoaded) fetchGoals();
    if (!eventsLoaded) fetchEvents();
    if (!moneyLoaded) fetchMoney();
    if (!quotesLoaded) fetchQuotes();
    if (!settingsLoaded) loadSettings();
    if (!timeTableLoaded) fetchTimeTable();
    if (!tasksLoaded) fetchTasks();
    if (!taskSlotLinksLoaded) fetchTaskSlotLinks();
    if (!newsLoaded) fetchNewsCategories();
    setQuoteIndex(Math.floor(Math.random() * 1000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    for (const c of newsCategories) fetchCachedItems(c.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newsCategories.length]);

  const anyNewsRefreshing = Object.values(newsLoadingByCategory).some(Boolean);

  // Same cross-category "top pick per category, sorted by recency" as desktop's Dashboard — blog
  // categories excluded here, since their items get the dedicated, categorized "Blog Updates"
  // section below instead (every item, not just one pick per blog).
  const importantNews = useMemo(() => {
    const topPerCategory = newsCategories
      .filter((c) => c.type !== 'blog')
      .map((c) => itemsByCategory[c.id]?.[0])
      .filter((item): item is NonNullable<typeof item> => !!item);
    return [...topPerCategory]
      .sort((a, b) => new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime())
      .slice(0, 4);
  }, [newsCategories, itemsByCategory]);

  // Every blog category's AI digest items at once, grouped by the short topic label the AI
  // assigned each one — see desktop DashboardScreen.tsx's identical memo for the full reasoning.
  const blogUpdatesByCategory = useMemo(() => {
    const blogCategories = newsCategories.filter((c) => c.type === 'blog');
    const groups = new Map<string, NewsItem[]>();
    for (const c of blogCategories) {
      for (const item of itemsByCategory[c.id] ?? []) {
        const key = item.category?.trim() || c.name;
        const existing = groups.get(key) ?? [];
        existing.push(item);
        groups.set(key, existing);
      }
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [newsCategories, itemsByCategory]);

  const currentQuote = useMemo(
    () => (quotes.length ? quotes[quoteIndex % quotes.length] : pickRandomQuote(quotes)),
    [quotes, quoteIndex]
  );

  const today = new Date();
  const todayDayOfWeek = today.getDay();

  const activeGoals = useMemo(() => goals.filter((g) => g.status === 'active'), [goals]);
  const upcomingEvents = useMemo(
    () =>
      [...events]
        .filter((e) => new Date(e.startAt) >= new Date(today.toDateString()))
        .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
        .slice(0, 3),
    [events]
  );
  const netThisMonth = useMemo(
    () => savingsEntries.filter((e) => isSameMonth(e.date, today)).reduce((sum, e) => sum + (e.type === 'expense' ? -e.amount : e.amount), 0),
    [savingsEntries]
  );
  const totalSavings = useMemo(() => computeTotalSavings(savingsEntries), [savingsEntries]);
  const todaySchedule = useMemo(
    () => schedules.find((s) => s.dayOfWeek === todayDayOfWeek && s.tableId === activeTableId),
    [schedules, todayDayOfWeek, activeTableId]
  );
  const todaySlots = useMemo(
    () => slots.filter((s) => s.dayOfWeek === todayDayOfWeek && s.tableId === activeTableId).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [slots, todayDayOfWeek, activeTableId]
  );
  const linkedTasksBySlotId = useMemo(() => {
    const map: Record<string, { id: string; title: string; status: string }[]> = {};
    for (const link of taskSlotLinks) {
      const task = tasks.find((t) => t.id === link.taskId);
      if (!task) continue;
      (map[link.slotId] ??= []).push({ id: task.id, title: task.title, status: task.status });
    }
    return map;
  }, [taskSlotLinks, tasks]);
  const jumpToTask = (task: { id: string }) => {
    const full = tasks.find((t) => t.id === task.id);
    if (!full?.linkedGoalId) return;
    useUiFocusStore.getState().setGoalFocus(full.linkedGoalId);
    onNavigate('goals');
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted">
          {greetingFor(today.getHours())} — {today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">Here's where things stand.</h1>
      </div>

      {currentQuote && (
        <Card className="flex items-start gap-3 border-none bg-gradient-to-br from-accentLibrary/10 via-surface to-surface p-4">
          <QuoteIcon size={16} className="mt-0.5 shrink-0 text-accentLibrary" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1 text-sm italic leading-relaxed text-foreground/90">
              <span className="shrink-0">"</span>
              <div className="min-w-0 flex-1">
                <QuoteText text={currentQuote.text} className="text-sm italic leading-relaxed text-foreground/90" />
              </div>
              <span className="shrink-0">"</span>
            </div>
            {currentQuote.author && <p className="mt-1.5 text-xs text-muted">— {currentQuote.author}</p>}
          </div>
          {quotes.length > 1 && (
            <button onClick={() => setQuoteIndex((i) => i + 1)} className="shrink-0 rounded-lg p-1.5 text-muted active:bg-background">
              <Shuffle size={14} />
            </button>
          )}
        </Card>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        <StatChip label="Goals" value={String(activeGoals.length)} onClick={() => onNavigate('goals')} />
        <StatChip label="Events" value={String(upcomingEvents.length)} onClick={() => onNavigate('calendar')} />
        <StatChip label="Savings" value={formatCurrency(totalSavings, currency)} small onClick={() => onNavigate('money')} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Goals in motion</CardTitle>
          <Badge tone="goals">{activeGoals.length}</Badge>
        </CardHeader>
        <CardContent className="space-y-3">
          {activeGoals.length === 0 ? (
            <p className="text-xs text-muted">No active goals yet.</p>
          ) : (
            activeGoals.slice(0, 3).map((g) => (
              <div key={g.id}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="truncate font-medium">{g.title}</span>
                  <span className="shrink-0 text-muted">{g.progressPct}%</span>
                </div>
                <ProgressBar value={g.progressPct} toneClassName="bg-accentGoals" />
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What's next</CardTitle>
          <Badge tone="calendar">{upcomingEvents.length}</Badge>
        </CardHeader>
        <CardContent className="space-y-2">
          {upcomingEvents.length === 0 ? (
            <p className="text-xs text-muted">Nothing on the calendar.</p>
          ) : (
            upcomingEvents.map((e) => (
              <div key={e.id} className="flex items-center gap-2.5 rounded-xl bg-background px-3 py-2">
                <div className="h-1.5 w-1.5 shrink-0 rounded-full bg-accentCalendar" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{e.title}</p>
                  <p className="text-xs text-muted">{formatDate(e.startAt)}</p>
                </div>
              </div>
            ))
          )}
          {netThisMonth !== 0 && (
            <p className="pt-1 text-xs text-muted">
              {netThisMonth >= 0 ? '+' : ''}
              {formatCurrency(netThisMonth, currency)} this month
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Today's Time Table — {DAY_NAMES[todayDayOfWeek]}</CardTitle>
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
            <button
              onClick={() => setDashboardTimeTableView('list')}
              className={clsx(
                'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                dashboardTimeTableView === 'list' ? 'bg-surface text-foreground shadow-sm' : 'text-muted'
              )}
            >
              <LayoutList size={12} />
            </button>
            <button
              onClick={() => setDashboardTimeTableView('clock')}
              className={clsx(
                'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                dashboardTimeTableView === 'clock' ? 'bg-surface text-foreground shadow-sm' : 'text-muted'
              )}
            >
              <Watch size={12} />
            </button>
          </div>
        </CardHeader>
        <CardContent>
          {todaySlots.length === 0 ? (
            <p className="text-xs text-muted">Nothing scheduled today.</p>
          ) : dashboardTimeTableView === 'clock' ? (
            clockStyle === 'liveRotating' ? (
              <LiveRotatingClock
                schedule={todaySchedule}
                slots={todaySlots}
                timeFormat={clockTimeFormat}
                linkedTasksBySlotId={linkedTasksBySlotId}
                onTaskClick={jumpToTask}
              />
            ) : (
              <TimeTableClock schedule={todaySchedule} slots={todaySlots} linkedTasksBySlotId={linkedTasksBySlotId} onTaskClick={jumpToTask} />
            )
          ) : (
            <div className="space-y-1.5">
              {todaySlots.map((slot) => {
                const linkedTasks = taskSlotLinks
                  .filter((l) => l.slotId === slot.id)
                  .map((l) => tasks.find((t) => t.id === l.taskId))
                  .filter((t): t is NonNullable<typeof t> => !!t);
                return (
                  <div key={slot.id} className="rounded-xl bg-background px-3 py-2">
                    <div className="flex items-center gap-3">
                      <span className="w-20 shrink-0 text-xs text-muted">
                        {slot.startTime}–{slot.endTime}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{slot.label}</p>
                        {slot.notes && <p className="truncate text-xs text-muted">{slot.notes}</p>}
                      </div>
                    </div>
                    {linkedTasks.length > 0 && (
                      <div className="ml-[5.75rem] mt-1.5 flex flex-wrap gap-1.5">
                        {linkedTasks.map((t) => (
                          <button
                            key={t.id}
                            onClick={() => {
                              if (!t.linkedGoalId) return;
                              useUiFocusStore.getState().setGoalFocus(t.linkedGoalId);
                              onNavigate('goals');
                            }}
                            className={clsx(
                              'rounded-full bg-surface px-2 py-0.5 text-[11px]',
                              t.status === 'done' ? 'text-muted line-through' : 'text-accentGoals'
                            )}
                          >
                            {t.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {importantNews.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Newspaper size={15} className="text-accentLibrary" />
              Important News
            </CardTitle>
            <button
              onClick={() => refreshAllNews()}
              disabled={anyNewsRefreshing}
              className="rounded-lg p-1.5 text-muted active:bg-background disabled:opacity-50"
            >
              <RefreshCw size={14} className={anyNewsRefreshing ? 'animate-spin' : undefined} />
            </button>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {importantNews.map((item) => (
              <button
                key={item.id}
                onClick={() => getApi().system.openExternal(item.url)}
                className="flex w-full items-start gap-2 rounded-xl bg-background px-3 py-2.5 text-left active:opacity-70"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  {item.summary && <p className="truncate text-xs text-muted">{item.summary}</p>}
                  {item.source && <p className="mt-0.5 truncate text-[11px] text-muted">{item.source}</p>}
                </div>
                <ExternalLink size={13} className="mt-0.5 shrink-0 text-muted" />
              </button>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Shown whenever at least one blog category exists, even before anything's been fetched —
          otherwise there's no way to even see a Refresh button for a blog that's never been
          summarized yet. See desktop DashboardScreen.tsx's identical note for the real gap this
          fixes. */}
      {newsCategories.some((c) => c.type === 'blog') && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Newspaper size={15} className="text-accentLibrary" />
              Blog Updates
            </CardTitle>
            <button
              onClick={() => refreshAllNews()}
              disabled={anyNewsRefreshing}
              className="rounded-lg p-1.5 text-muted active:bg-background disabled:opacity-50"
            >
              <RefreshCw size={14} className={anyNewsRefreshing ? 'animate-spin' : undefined} />
            </button>
          </CardHeader>
          <CardContent className="space-y-4">
            {blogUpdatesByCategory.length === 0 ? (
              <EmptyState
                title="Nothing fetched yet"
                description="Tap refresh to have the AI read your blogs and summarize what's new."
                action={
                  <Button size="sm" onClick={() => refreshAllNews()} disabled={anyNewsRefreshing}>
                    <RefreshCw size={13} className={anyNewsRefreshing ? 'animate-spin' : undefined} />
                    {anyNewsRefreshing ? 'Fetching…' : 'Refresh now'}
                  </Button>
                }
              />
            ) : (
              blogUpdatesByCategory.map(([category, items]) => (
                <div key={category} className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">{category}</p>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => getApi().system.openExternal(item.url)}
                      className="flex w-full items-start gap-2 rounded-xl bg-background px-3 py-2.5 text-left active:opacity-70"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{item.title}</p>
                        {item.summary && <p className="truncate text-xs text-muted">{item.summary}</p>}
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-accentLibrary">
                          {item.source} · Read more <ExternalLink size={11} className="shrink-0" />
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function StatChip({ label, value, small, onClick }: { label: string; value: string; small?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-xl border border-border bg-surface p-3 text-left active:bg-background">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={small ? 'mt-0.5 truncate text-sm font-semibold' : 'mt-0.5 text-lg font-semibold'}>{value}</p>
    </button>
  );
}
