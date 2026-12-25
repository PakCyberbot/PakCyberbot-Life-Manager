import { useHighlightsStore, useReadingLogsStore } from './libraryStores';
import * as planner from './plannerStores';
import { useBirthdaysStore } from './useBirthdaysStore';
import { useBooksStore } from './useBooksStore';
import { useCalendarStore } from './useCalendarStore';
import { useEarningWaysStore } from './useEarningWaysStore';
import { useEntertainmentStore } from './useEntertainmentStore';
import { useFileManagerStore } from './useFileManagerStore';
import { useGoalsStore } from './useGoalsStore';
import { useHealthStore } from './useHealthStore';
import { useJobsStore } from './useJobsStore';
import { useMilestonesStore } from './useMilestonesStore';
import { useMindMapsStore } from './useMindMapsStore';
import { useMoneyStore } from './useMoneyStore';
import { useNewsStore } from './useNewsStore';
import { useQuotesStore } from './useQuotesStore';
import { useSettingsStore } from './useSettingsStore';
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';
import { useTasksStore } from './useTasksStore';
import { useTimeTableStore } from './useTimeTableStore';
import { useVideosStore } from './useVideosStore';
import { useWebLinksStore } from './useWebLinksStore';

/** Reloads every store that has data on screen, after rows changed underneath them (a sync merged
 * in another device's changes, or something came back from Trash). */
export async function refreshLoadedStores(): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  const reload = <T extends { loaded: boolean }>(store: { getState: () => T }, fetch: (state: T) => Promise<unknown>) => {
    if (store.getState().loaded) jobs.push(fetch(store.getState()));
  };
  reload(useGoalsStore, (s) => s.fetchGoals());
  reload(useTasksStore, (s) => s.fetchTasks());
  reload(useTaskSlotLinksStore, (s) => s.fetchLinks());
  reload(useCalendarStore, (s) => s.fetchEvents());
  reload(useBirthdaysStore, (s) => s.fetchBirthdays());
  reload(useMoneyStore, (s) => s.fetchAll());
  reload(useSettingsStore, (s) => s.load());
  reload(useBooksStore, (s) => s.fetchBooks());
  reload(useVideosStore, (s) => s.fetchVideos());
  reload(useWebLinksStore, (s) => s.fetchWebLinks());
  reload(useQuotesStore, (s) => s.fetchQuotes());
  reload(useEntertainmentStore, (s) => s.fetchItems());
  reload(useEarningWaysStore, (s) => s.fetchItems());
  reload(useFileManagerStore, (s) => s.fetchAll());
  reload(useTimeTableStore, (s) => s.fetchAll());
  reload(useHealthStore, (s) => s.fetchAll());
  reload(useMindMapsStore, (s) => s.fetchMaps());
  reload(useNewsStore, async (s) => {
    await s.fetchCategories();
    await Promise.all(Object.keys(s.itemsByCategory).map((id) => s.fetchCachedItems(id)));
  });
  reload(useJobsStore, async (s) => {
    await s.fetchSearches();
    await Promise.all(Object.keys(s.listingsBySearch).map((id) => s.fetchCachedListings(id)));
  });
  for (const store of [
    planner.useHabitsStore,
    planner.useDailyLogsStore,
    planner.useAreasStore,
    planner.useInboxStore,
    planner.useNotesStore,
    planner.usePeopleStore,
    planner.useBillsStore,
    planner.useLoansStore,
    planner.useSavingTargetsStore,
    planner.useTargetDepositsStore,
    planner.useReviewsStore,
    useHighlightsStore,
    useReadingLogsStore,
  ]) {
    reload<{ loaded: boolean; fetch: () => Promise<void> }>(store, (s) => s.fetch());
  }
  jobs.push(useMilestonesStore.getState().fetchAll());
  await Promise.all(jobs);
}
