import { lazy, Suspense, useEffect, useState } from 'react';
import { getApi, useQuickAddStore, useSettingsStore, useUiFocusStore } from '@life-manager/core';
import type { ToggleableSectionId } from '@life-manager/shared';
import { ThemeProvider } from './theme/ThemeProvider';
import { AppFeedback } from './components/feedback/AppFeedback';
import { Welcome } from './components/feedback/Welcome';
import { ErrorBoundary } from './components/feedback/ErrorBoundary';
import { AskHost } from './ai/AskDialog';
import { AppLock } from './lock/AppLock';
import { CommandPalette } from './components/quick/CommandPalette';
import { AppShell } from './layout/AppShell';
import { useHistory } from './layout/useHistory';
import { DashboardScreen } from './screens/DashboardScreen';

// Each section loads when it's first opened, so starting the app doesn't mean reading all of them.
const GoalsScreen = lazy(() => import('./screens/GoalsScreen').then((m) => ({ default: m.GoalsScreen })));
const CalendarScreen = lazy(() => import('./screens/CalendarScreen').then((m) => ({ default: m.CalendarScreen })));
const TimeTableScreen = lazy(() => import('./screens/TimeTableScreen').then((m) => ({ default: m.TimeTableScreen })));
const MoneyScreen = lazy(() => import('./screens/MoneyScreen').then((m) => ({ default: m.MoneyScreen })));
const LibraryScreen = lazy(() => import('./screens/LibraryScreen').then((m) => ({ default: m.LibraryScreen })));
const NewsScreen = lazy(() => import('./screens/NewsScreen').then((m) => ({ default: m.NewsScreen })));
const EntertainmentScreen = lazy(() => import('./screens/EntertainmentScreen').then((m) => ({ default: m.EntertainmentScreen })));
const EarningWaysScreen = lazy(() => import('./screens/EarningWaysScreen').then((m) => ({ default: m.EarningWaysScreen })));
const JobsScreen = lazy(() => import('./screens/JobsScreen').then((m) => ({ default: m.JobsScreen })));
const FileManagerScreen = lazy(() => import('./screens/FileManagerScreen').then((m) => ({ default: m.FileManagerScreen })));
const HealthScreen = lazy(() => import('./screens/HealthScreen').then((m) => ({ default: m.HealthScreen })));
const MindMapsScreen = lazy(() => import('./screens/MindMapsScreen').then((m) => ({ default: m.MindMapsScreen })));
const InboxPage = lazy(() => import('./planner/InboxPage').then((m) => ({ default: m.InboxPage })));
const HabitsPage = lazy(() => import('./planner/HabitsPage').then((m) => ({ default: m.HabitsPage })));
const ReviewPage = lazy(() => import('./planner/ReviewPage').then((m) => ({ default: m.ReviewPage })));
const NotesPage = lazy(() => import('./planner/NotesPage').then((m) => ({ default: m.NotesPage })));
const PeoplePage = lazy(() => import('./planner/PeoplePage').then((m) => ({ default: m.PeoplePage })));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));

export function App() {
  const { screen, navigate, back, forward } = useHistory();
  const [searchOpen, setSearchOpen] = useState(false);
  const enabledSections = useSettingsStore((s) => s.enabledSections);

  // A section switched off while it's open would leave nothing on screen.
  useEffect(() => {
    if (screen !== 'dashboard' && screen !== 'settings' && enabledSections[screen as ToggleableSectionId] === false) navigate('dashboard');
  }, [screen, enabledSections, navigate]);

  // A clicked notification, or something picked from the tray menu.
  useEffect(
    () =>
      getApi().system.onOpenRequest(({ section, refId, quickAdd }) => {
        if (quickAdd) useQuickAddStore.getState().openQuickAdd();
        if (section === 'calendar' && refId) useUiFocusStore.getState().setEventFocus(refId);
        if (section) navigate(section);
      }),
    [navigate]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'k' && key !== 'n') return;
      e.preventDefault();
      // Not on top of a form that's being filled in.
      if (document.querySelector('[role="dialog"]')) return;
      if (key === 'k') setSearchOpen(true);
      else useQuickAddStore.getState().openQuickAdd();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <ThemeProvider>
      <AppLock>
      <AppShell screen={screen} onNavigate={navigate} onSearch={() => setSearchOpen(true)} history={{ back, forward }}>
        <ErrorBoundary key={screen}>
          <Suspense fallback={null}>
            {screen === 'dashboard' && <DashboardScreen onNavigate={navigate} />}
            {screen === 'goals' && <GoalsScreen onNavigate={navigate} />}
            {screen === 'calendar' && <CalendarScreen onNavigate={navigate} />}
            {screen === 'timeTable' && <TimeTableScreen onNavigate={navigate} />}
            {screen === 'money' && <MoneyScreen />}
            {screen === 'library' && <LibraryScreen />}
            {screen === 'news' && <NewsScreen />}
            {screen === 'entertainment' && <EntertainmentScreen />}
            {screen === 'earningWays' && <EarningWaysScreen />}
            {screen === 'jobs' && <JobsScreen onNavigate={navigate} />}
            {screen === 'fileManager' && <FileManagerScreen />}
            {screen === 'health' && <HealthScreen />}
            {screen === 'mindMaps' && <MindMapsScreen onNavigate={navigate} />}
            {screen === 'inbox' && <InboxPage onNavigate={navigate} />}
            {screen === 'habits' && <HabitsPage />}
            {screen === 'review' && <ReviewPage onNavigate={navigate} />}
            {screen === 'notes' && <NotesPage onNavigate={navigate} />}
            {screen === 'people' && <PeoplePage />}
            {screen === 'settings' && <SettingsScreen />}
          </Suspense>
        </ErrorBoundary>
      </AppShell>
      {searchOpen && <CommandPalette onClose={() => setSearchOpen(false)} onNavigate={navigate} />}
      <AskHost onNavigate={navigate} />
      <Welcome onOpenSettings={() => navigate('settings')} />
      <AppFeedback />
      </AppLock>
    </ThemeProvider>
  );
}
