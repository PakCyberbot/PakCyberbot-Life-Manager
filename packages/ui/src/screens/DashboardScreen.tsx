import { type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Clock,
  ExternalLink,
  LayoutGrid,
  LayoutList,
  Newspaper,
  Quote as QuoteIcon,
  RefreshCw,
  Shuffle,
  Target,
  Wallet,
  Watch,
} from 'lucide-react';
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
import { DAY_NAMES, formatCurrency, formatDate, formatMinutes, isSameMonth, minutesBetween, occurrenceTimeLabel, relativeDayLabel, toLocalDateKey, upcomingOccurrences, type NewsItem, type ToggleableSectionId } from '@life-manager/shared';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ProgressBar } from '../components/ui/ProgressBar';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { QuoteText } from '../components/ui/QuoteText';
import { TimeTableClock } from '../components/timetable/ClockView';
import { LiveRotatingClock } from '../components/timetable/LiveRotatingClock';
import { CardBoard, type BoardCard } from '../components/dashboard/CardBoard';
import { useTrendsCard } from '../components/ui/Charts';
import { useHabitsCard } from '../planner/HabitsCard';
import { TodayPanel } from '../components/dashboard/TodayPanel';
import type { ScreenId } from '../navigation';
import { eventColor } from '../components/calendar/eventColors';
import clsx from 'clsx';

const greetingFor = (hour: number) => {
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};

export function DashboardScreen({ onNavigate }: { onNavigate: (s: ScreenId) => void }) {
  const { goals, fetchGoals, loaded: goalsLoaded } = useGoalsStore();
  const { events, fetchEvents, loaded: eventsLoaded } = useCalendarStore();
  const { entries: savingsEntries, fetchAll, loaded: moneyLoaded } = useMoneyStore();
  const { quotes, fetchQuotes, loaded: quotesLoaded } = useQuotesStore();
  const {
    currency: defaultCurrency,
    clockStyle,
    clockTimeFormat,
    dashboardTimeTableView,
    enabledSections,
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
  const [customizing, setCustomizing] = useState(false);

  useEffect(() => {
    if (!goalsLoaded) fetchGoals();
    if (!eventsLoaded) fetchEvents();
    if (!moneyLoaded) fetchAll();
    if (!quotesLoaded) fetchQuotes();
    if (!settingsLoaded) loadSettings();
    if (!timeTableLoaded) fetchTimeTable();
    if (!tasksLoaded) fetchTasks();
    if (!taskSlotLinksLoaded) fetchTaskSlotLinks();
    if (!newsLoaded) fetchNewsCategories();
    setQuoteIndex(Math.floor(Math.random() * 1000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cached items only — the Dashboard never triggers a live fetch itself (News & Updates' own
  // Refresh/Refresh all does that) *automatically* on mount — but both the Important News and
  // Blog Updates cards below also carry their own manual refresh button (refreshAllNews), since
  // otherwise this whole screen could only ever show whatever News & Updates happened to have
  // fetched last, with no way to pull fresh content without leaving the Dashboard.
  useEffect(() => {
    for (const c of newsCategories) fetchCachedItems(c.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newsCategories.length]);

  const anyNewsRefreshing = Object.values(newsLoadingByCategory).some(Boolean);

  // One curated "important news" cross-section: each category's own AI ranking already puts its
  // most relevant item first, so taking just that one per category and sorting the results by
  // recency gives a quick spread across everything you follow, rather than one category
  // dominating the box. Capped at 5 so it stays a glance, not another full feed. Blog categories
  // are deliberately excluded here — their own AI digest items get the dedicated, categorized
  // "Blog Updates" section below instead (every item, not just one pick per blog), so a blog's
  // top post isn't shown twice in two different shapes on the same screen.
  const importantNews = useMemo(() => {
    const topPerCategory = newsCategories
      .filter((c) => c.type !== 'blog')
      .map((c) => itemsByCategory[c.id]?.[0])
      .filter((item): item is NonNullable<typeof item> => !!item);
    return [...topPerCategory]
      .sort((a, b) => new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime())
      .slice(0, 5);
  }, [newsCategories, itemsByCategory]);

  // Every blog category's AI digest items (summarizeBlogDigest, main.ts) at once — unlike
  // Important News above, not capped to one pick per blog, since the whole point here is "what's
  // new across everything I follow," grouped by the short topic label the AI assigned each item
  // (falls back to the blog's own name when an item has no category, which is already rare since
  // the prompt always asks for one, but keeps every item visible either way).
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

  const activeGoals = useMemo(() => goals.filter((g) => g.status === 'active'), [goals]);
  const avgProgress = useMemo(
    () => (activeGoals.length ? Math.round(activeGoals.reduce((s, g) => s + g.progressPct, 0) / activeGoals.length) : 0),
    [activeGoals]
  );

  const upcomingEvents = useMemo(() => upcomingOccurrences(events, new Date()), [events]);

  const netThisMonth = useMemo(() => {
    return savingsEntries
      .filter((e) => isSameMonth(e.date, today))
      .reduce((sum, e) => sum + (e.type === 'expense' ? -e.amount : e.amount), 0);
  }, [savingsEntries]);

  const totalSavings = useMemo(() => computeTotalSavings(savingsEntries), [savingsEntries]);

  const todayDayOfWeek = today.getDay();
  const todaySchedule = useMemo(
    () => schedules.find((s) => s.dayOfWeek === todayDayOfWeek && s.tableId === activeTableId),
    [schedules, todayDayOfWeek, activeTableId]
  );
  const todaySlots = useMemo(
    () =>
      slots
        .filter((s) => s.dayOfWeek === todayDayOfWeek && s.tableId === activeTableId)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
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

  const on = (id: ToggleableSectionId) => enabledSections[id] !== false;
  const trends = useTrendsCard();
  const habits = useHabitsCard(() => onNavigate('habits'));
  const cards: BoardCard[] = [
    { id: 'today', title: 'Today', wide: true, content: <TodayPanel onNavigate={onNavigate} /> },
    { id: 'habits', title: 'Habits', wide: true, content: on('habits') ? habits : null },
    {
      id: 'stats',
      title: 'Numbers',
      wide: true,
      content: (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={<Target size={16} />}
          accent="text-accentGoals bg-accentGoals/10"
          label="Active goals"
          value={String(activeGoals.length)}
          sub={activeGoals.length ? `${avgProgress}% avg. progress` : 'None yet'}
          onClick={() => onNavigate('goals')}
        />
        <StatCard
          icon={<CalendarDays size={16} />}
          accent="text-accentCalendar bg-accentCalendar/10"
          label="Upcoming events"
          value={String(upcomingEvents.length)}
          sub={upcomingEvents[0] ? `Next: ${relativeDayLabel(toLocalDateKey(upcomingEvents[0].start), new Date())}` : 'Nothing scheduled'}
          onClick={() => onNavigate('calendar')}
        />
        <StatCard
          icon={<Wallet size={16} />}
          accent="text-accentMoney bg-accentMoney/10"
          label="Total savings"
          value={<span className="private">{formatCurrency(totalSavings, defaultCurrency)}</span>}
          sub={<><span className="private">{netThisMonth >= 0 ? '+' : ''}{formatCurrency(netThisMonth, defaultCurrency)}</span> this month</>}
          onClick={() => onNavigate('money')}
        />
      </div>
      ),
    },
    {
      id: 'timeTable',
      title: "Today's Time Table",
      tall: 2,
      content: on('timeTable') ? (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            <CalendarClock size={15} className="text-accentTimeTable" />
            Today's Time Table — {DAY_NAMES[todayDayOfWeek]}
          </CardTitle>
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
              <button
                onClick={() => setDashboardTimeTableView('list')}
                title="List view"
                className={clsx(
                  'flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  dashboardTimeTableView === 'list' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
                )}
              >
                <LayoutList size={13} /> List
              </button>
              <button
                onClick={() => setDashboardTimeTableView('clock')}
                title="Clock view"
                className={clsx(
                  'flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  dashboardTimeTableView === 'clock' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
                )}
              >
                <Watch size={13} /> Clock
              </button>
            </div>
            <button onClick={() => onNavigate('timeTable')} className="text-xs font-medium text-accentTimeTable hover:underline">
              Full Time Table →
            </button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {todaySchedule && (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Clock size={12} />
              Awake {todaySchedule.wakeTime}–{todaySchedule.sleepTime} ({formatMinutes(minutesBetween(todaySchedule.wakeTime, todaySchedule.sleepTime))})
            </p>
          )}
          {todaySlots.length === 0 ? (
            <EmptyState title="Nothing scheduled today" description="Add time slots in Time Table to see today's plan here." />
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
                  <div key={slot.id} className="rounded-xl bg-background px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="w-24 shrink-0 text-xs text-muted">
                        {slot.startTime}–{slot.endTime}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{slot.label}</p>
                        {slot.notes && <p className="truncate text-xs text-muted">{slot.notes}</p>}
                      </div>
                    </div>
                    {linkedTasks.length > 0 && (
                      <div className="ml-[6.75rem] mt-1.5 flex flex-wrap gap-1.5">
                        {linkedTasks.map((t) => (
                          <button
                            key={t.id}
                            onClick={() => {
                              if (!t.linkedGoalId) return;
                              useUiFocusStore.getState().setGoalFocus(t.linkedGoalId);
                              onNavigate('goals');
                            }}
                            title="Open this task's goal"
                            className={clsx(
                              'rounded-full bg-surface px-2 py-0.5 text-[11px] hover:text-accentGoals hover:underline',
                              t.status === 'done' ? 'text-muted line-through' : 'text-foreground'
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
      ) : null,
    },
    {
      id: 'goals',
      title: 'Goals in motion',
      content: on('goals') ? (
        <Card>
          <CardHeader>
            <CardTitle>Goals in motion</CardTitle>
            <Badge tone="goals">{activeGoals.length}</Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            {activeGoals.length === 0 ? (
              <EmptyState title="No active goals yet" description="Set your first target to see progress here." />
            ) : (
              activeGoals.slice(0, 4).map((g) => (
                <div key={g.id}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-medium">{g.title}</span>
                    <span className="text-muted">{g.progressPct}%</span>
                  </div>
                  <ProgressBar value={g.progressPct} toneClassName="bg-accentGoals" />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null,
    },
    {
      id: 'events',
      title: 'Coming up',
      content: on('calendar') ? (
        <Card>
          <CardHeader>
            <CardTitle>Coming up</CardTitle>
            <Badge tone="calendar">{upcomingEvents.length}</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            {upcomingEvents.length === 0 ? (
              <EmptyState title="Nothing on the calendar" description="Add an event to plan ahead." />
            ) : (
              upcomingEvents.slice(0, 4).map(({ event: e, ...o }) => (
                <div key={e.id} className="flex items-center gap-3 rounded-xl bg-background px-3 py-2.5">
                  <div className={clsx('h-2 w-2 shrink-0 rounded-full', eventColor(e.color).className)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{e.title}</p>
                    <p className="text-xs text-muted">
                      {relativeDayLabel(toLocalDateKey(o.start), new Date())} · {occurrenceTimeLabel({ event: e, ...o })}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null,
    },
    { id: 'trends', title: 'Trends', wide: true, content: trends },
    {
      id: 'quote',
      title: 'Life quote',
      content: currentQuote ? (
        <Card className="flex items-start gap-3 border-none bg-gradient-to-br from-accentLibrary/10 via-surface to-surface p-5">
          <QuoteIcon size={18} className="mt-0.5 shrink-0 text-accentLibrary" />
          <div className="min-w-0 flex-1">
            <QuoteText text={currentQuote.text} quoted className="text-sm italic leading-relaxed text-foreground/90" />
            {currentQuote.author && <p className="mt-1.5 text-xs text-muted">— {currentQuote.author}</p>}
          </div>
          {quotes.length > 1 && (
            <button
              onClick={() => setQuoteIndex((i) => i + 1)}
              title="Show another quote"
              className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-background hover:text-foreground"
            >
              <Shuffle size={14} />
            </button>
          )}
        </Card>
      ) : null,
    },
    {
      id: 'news',
      title: 'Important News',
      content: on('news') && importantNews.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Newspaper size={15} className="text-accentNews" />
              Important News
            </CardTitle>
            <div className="flex items-center gap-2">
              <button
                onClick={() => refreshAllNews()}
                disabled={anyNewsRefreshing}
                title="Refresh all News & Updates categories"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-background hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw size={13} className={anyNewsRefreshing ? 'animate-spin' : undefined} />
              </button>
              <button onClick={() => onNavigate('news')} className="text-xs font-medium text-accentNews hover:underline">
                All News & Updates →
              </button>
            </div>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {importantNews.map((item) => (
              <button
                key={item.id}
                onClick={() => getApi().system.openExternal(item.url)}
                className="group flex w-full items-start gap-2 rounded-xl bg-background px-3 py-2.5 text-left transition-colors hover:bg-border/40"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  {item.summary && <p className="truncate text-xs text-muted">{item.summary}</p>}
                  {item.source && <p className="mt-0.5 truncate text-[11px] text-muted">{item.source}</p>}
                </div>
                <ExternalLink size={13} className="mt-0.5 shrink-0 text-muted group-hover:text-foreground" />
              </button>
            ))}
          </CardContent>
        </Card>
      ) : null,
    },
    {
      id: 'blogs',
      title: 'Blog Updates',
      // Shown even before anything was fetched: its Refresh button is how the first summary arrives.
      content: on('news') && newsCategories.some((c) => c.type === 'blog') ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Newspaper size={15} className="text-accentNews" />
              Blog Updates
            </CardTitle>
            <div className="flex items-center gap-2">
              <button
                onClick={() => refreshAllNews()}
                disabled={anyNewsRefreshing}
                title="Refresh all blogs — reads each one and AI-summarizes what's new"
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-background hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw size={13} className={anyNewsRefreshing ? 'animate-spin' : undefined} />
                {anyNewsRefreshing ? 'Fetching…' : 'Refresh'}
              </button>
              <button onClick={() => onNavigate('news')} className="text-xs font-medium text-accentNews hover:underline">
                All News & Updates →
              </button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {blogUpdatesByCategory.length === 0 ? (
              <EmptyState
                title="Nothing fetched yet"
                description="Click Refresh to have the AI read your blogs and summarize what's new."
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
                      className="group flex w-full items-start gap-2 rounded-xl bg-background px-3 py-2.5 text-left transition-colors hover:bg-border/40"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{item.title}</p>
                        {item.summary && <p className="truncate text-xs text-muted">{item.summary}</p>}
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-accentNews">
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
      ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{greetingFor(today.getHours())}</h1>
        </div>
        {!customizing && (
          <Button size="sm" variant="ghost" className="text-muted" onClick={() => setCustomizing(true)}>
            <LayoutGrid size={14} /> Customize
          </Button>
        )}
      </div>
      <CardBoard cards={cards} prefKey="dashboard" columns editing={customizing} onDone={() => setCustomizing(false)} />
    </div>
  );
}

function StatCard({
  icon,
  accent,
  label,
  value,
  sub,
  onClick,
}: {
  icon: ReactNode;
  accent: string;
  label: string;
  value: ReactNode;
  sub: ReactNode;
  onClick: () => void;
}) {
  return (
    <Card
      onClick={onClick}
      className="cursor-pointer p-5 transition-transform hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className={`mb-3 flex h-8 w-8 items-center justify-center rounded-lg ${accent}`}>{icon}</div>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{sub}</p>
    </Card>
  );
}
