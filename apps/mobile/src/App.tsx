import { useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { getApi, useSettingsStore, useTimeTableStore, useUiFocusStore } from '@life-manager/core';
import {
  AppFeedback,
  AskHost,
  Button,
  buzz,
  closeTopDialog,
  Dialog,
  ErrorBoundary,
  HabitsPage,
  InboxPage,
  NotesPage,
  PeoplePage,
  ReviewPage,
  ThemeProvider,
  TimeTableScreen,
  Welcome,
} from '@life-manager/ui';
import { MobileShell } from './layout/MobileShell';
import type { ToggleableSectionId } from '@life-manager/shared';
import { isMobileSection, MOBILE_SECTIONS, type MobileScreenId } from './navigation';
import { rescheduleReminders, startReminders } from './notifications/reminders';
import { useShareIntentCapture } from './native/useShareIntentCapture';
import { runBackHandlers } from './native/backButtonStack';
import { MobileDashboardScreen } from './screens/MobileDashboardScreen';
import { MobileLibraryScreen } from './screens/MobileLibraryScreen';
import { MoreScreen } from './screens/MoreScreen';
import { MobileSettingsScreen } from './screens/MobileSettingsScreen';
import { GoalsView } from './screens/readonly/GoalsView';
import { CalendarView } from './screens/readonly/CalendarView';
import { SavingsView } from './screens/readonly/SavingsView';
import { EntertainmentView } from './screens/readonly/EntertainmentView';
import { EarningWaysView } from './screens/readonly/EarningWaysView';
import { JobsView } from './screens/readonly/JobsView';
import { HealthView } from './screens/readonly/HealthView';
import { NewsView } from './screens/readonly/NewsView';
import { MindMapsView } from './screens/MindMapsView';

function backTarget(screen: MobileScreenId): MobileScreenId {
  return screen === 'more' || useSettingsStore.getState().prefs.mobileTabs.includes(screen) ? 'dashboard' : 'more';
}

export function App() {
  const [screen, setScreen] = useState<MobileScreenId>('dashboard');
  const screenRef = useRef(screen);
  const { loaded, load } = useSettingsStore();
  const { pendingWebLinkShare, resolvePendingWebLinkShare, dismissPendingWebLinkShare } = useShareIntentCapture(setScreen);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  // Android's hardware/gesture back button had no listener registered anywhere in this app at
  // all before this — it fell through to Capacitor's default (exit/minimize), since a single-page
  // app has no real WebView history to step back through. runBackHandlers() first gives whatever
  // full-screen overlay/detail view is currently active (the PDF reader, Goals' own goal detail —
  // see backButtonStack.ts) first claim on the press; only once nothing claims it does this fall
  // through to the same "back to More" target every section screen's own SectionHeader already
  // uses, then "More/Library back to Dashboard," then a real exit from Dashboard itself — the
  // standard Android bottom-tab back convention.
  useEffect(() => {
    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      if (closeTopDialog() || runBackHandlers()) return;
      const current = screenRef.current;
      // Bottom-bar screens go back to Today, the rest to More, and Today itself leaves the app.
      if (current === 'dashboard') void CapacitorApp.exitApp();
      else setScreen(backTarget(current));
    });
    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, []);

  useEffect(() => {
    const ticked = (e: Event) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') buzz();
    };
    document.addEventListener('change', ticked);
    return () => document.removeEventListener('change', ticked);
  }, []);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  useEffect(() => {
    if (!loaded) return;
    void startReminders((section, refId) => {
      if (!isMobileSection(section)) return;
      if (section === 'calendar') useUiFocusStore.getState().setEventFocus(refId);
      setScreen(section);
    });
    // Data that arrived from another device can bring or remove reminders.
    const stopListening = getApi().drive.onDataChanged(() => rescheduleReminders());
    // The app may have been in the background since yesterday.
    const resumed = CapacitorApp.addListener('resume', () => {
      useTimeTableStore.getState().refreshActiveTable();
      rescheduleReminders();
    });
    return () => {
      stopListening();
      void resumed.then((handle) => handle.remove());
    };
  }, [loaded]);

  // Every section's own back arrow asks for 'more'; one with its own tab came from Today instead.
  const openFromSection = (to: MobileScreenId) => setScreen(to === 'more' ? backTarget(screen) : to);

  /** For screens shared with desktop, which can name sections the phone doesn't have. */
  const openShared = (to: ToggleableSectionId) => {
    if (isMobileSection(to)) setScreen(to);
  };

  return (
    <ThemeProvider>
      <MobileShell screen={screen} onNavigate={setScreen}>
        <ErrorBoundary key={screen}>
        {screen === 'dashboard' && <MobileDashboardScreen onNavigate={setScreen} />}
        {screen === 'library' && <MobileLibraryScreen />}
        {screen === 'more' && <MoreScreen onNavigate={setScreen} />}
        {screen === 'settings' && <MobileSettingsScreen onNavigate={setScreen} />}
        {screen === 'goals' && <GoalsView onNavigate={openFromSection} />}
        {screen === 'calendar' && <CalendarView onNavigate={openFromSection} />}
        {screen === 'money' && <SavingsView onNavigate={openFromSection} />}
        {screen === 'entertainment' && <EntertainmentView onNavigate={openFromSection} />}
        {screen === 'earningWays' && <EarningWaysView onNavigate={openFromSection} />}
        {screen === 'jobs' && <JobsView onNavigate={openFromSection} />}
        {screen === 'health' && <HealthView onNavigate={openFromSection} />}
        {screen === 'news' && <NewsView onNavigate={openFromSection} />}
        {screen === 'mindMaps' && <MindMapsView onNavigate={openFromSection} />}
        {screen === 'timeTable' && <TimeTableScreen onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'inbox' && <InboxPage onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'habits' && <HabitsPage onBack={() => openFromSection('more')} />}
        {screen === 'review' && <ReviewPage onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'notes' && <NotesPage onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'people' && <PeoplePage onBack={() => openFromSection('more')} />}
        </ErrorBoundary>
      </MobileShell>
      <AskHost onNavigate={openShared} />
      <Welcome sections={MOBILE_SECTIONS} onOpenSettings={() => setScreen('settings')} />
      <AppFeedback />
      <Dialog
        open={!!pendingWebLinkShare}
        onClose={dismissPendingWebLinkShare}
        title="Save this link"
      >
        <div className="space-y-3">
          <p className="truncate text-xs text-muted">{pendingWebLinkShare?.url}</p>
          <p className="text-sm">Is this a short read or a long one?</p>
          <div className="flex gap-2">
            <Button className="flex-1" variant="outline" onClick={() => resolvePendingWebLinkShare('short')}>
              Short read
            </Button>
            <Button className="flex-1" onClick={() => resolvePendingWebLinkShare('long')}>
              Long read
            </Button>
          </div>
          <Button variant="ghost" className="w-full" onClick={dismissPendingWebLinkShare}>
            Don't save
          </Button>
        </div>
      </Dialog>
    </ThemeProvider>
  );
}
