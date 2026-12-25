import { useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { getApi, useCalendarStore, useSettingsStore, useTimeTableStore } from '@life-manager/core';
import {
  AppFeedback,
  Button,
  closeTopDialog,
  Dialog,
  ErrorBoundary,
  HabitsPage,
  InboxPage,
  NotesPage,
  PeoplePage,
  ReviewPage,
  ThemeProvider,
  Welcome,
} from '@life-manager/ui';
import { MobileShell } from './layout/MobileShell';
import type { ToggleableSectionId } from '@life-manager/shared';
import { isMobileSection, MOBILE_SECTIONS, type MobileScreenId } from './navigation';
import { scheduleTimeTableNotifications, TIME_TABLE_NOTIFICATIONS_SETTING_KEY } from './notifications/timeTableNotifications';
import { scheduleCalendarNotifications, CALENDAR_NOTIFICATIONS_SETTING_KEY } from './notifications/calendarNotifications';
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
  const { slots, activeTableId, fetchAll: fetchTimeTable, loaded: timeTableLoaded } = useTimeTableStore();
  const { events, fetchEvents, loaded: calendarLoaded } = useCalendarStore();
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
    if (!loaded) load();
    if (!timeTableLoaded) fetchTimeTable();
    if (!calendarLoaded) fetchEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, timeTableLoaded, calendarLoaded]);

  // Keeps notifications in sync across restarts if the user already turned
  // the setting on — re-scheduling is cheap (cancel-then-replace) and this
  // only fires once both settings and Time Table data are actually loaded.
  useEffect(() => {
    if (!loaded || !timeTableLoaded) return;
    getApi()
      .settings.get(TIME_TABLE_NOTIFICATIONS_SETTING_KEY)
      .then((value) => {
        if (value === 'on') void scheduleTimeTableNotifications(slots.filter((s) => s.tableId === activeTableId));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, timeTableLoaded, slots, activeTableId]);

  // Same reschedule-on-boot pattern as Time Table above, for Calendar's own 1-day-before/at-time
  // notification pair.
  useEffect(() => {
    if (!loaded || !calendarLoaded) return;
    getApi()
      .settings.get(CALENDAR_NOTIFICATIONS_SETTING_KEY)
      .then((value) => {
        if (value === 'on') void scheduleCalendarNotifications(events);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, calendarLoaded, events]);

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
        {screen === 'inbox' && <InboxPage onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'habits' && <HabitsPage onBack={() => openFromSection('more')} />}
        {screen === 'review' && <ReviewPage onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'notes' && <NotesPage onBack={() => openFromSection('more')} onNavigate={openShared} />}
        {screen === 'people' && <PeoplePage onBack={() => openFromSection('more')} />}
        </ErrorBoundary>
      </MobileShell>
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
