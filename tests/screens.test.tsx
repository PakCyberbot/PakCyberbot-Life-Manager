// @vitest-environment jsdom
// Opens every section of both apps and works through the most used flows, on a fake window.api.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { refreshLoadedStores, useFeedbackStore, useQuickAddStore, useSettingsStore, type LifeManagerApi } from '@life-manager/core';
import { newId, TOGGLEABLE_SECTIONS } from '@life-manager/shared';
import { App as DesktopApp, sectionMeta } from '@life-manager/ui';
import { App as PhoneApp } from '../apps/mobile/src/App';
import { MOBILE_SECTIONS } from '../apps/mobile/src/navigation';
import { memoryStorage } from './memoryStorage';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: () => ({ promise: new Promise(() => {}) }) }));
const { plugin } = vi.hoisted(() => ({
  plugin: new Proxy({}, { get: (_t, name) => (name === 'then' ? undefined : async () => (name === 'addListener' ? { remove: async () => {} } : {})) }),
}));
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), registerPlugin: () => plugin }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: plugin }));

/** Answers every call: nothing found, nothing to listen to. */
const quiet = (answers: Record<string, unknown> = {}) =>
  new Proxy(answers, { get: (_t, name: string) => (name in answers ? answers[name] : name.startsWith('on') ? () => () => {} : async () => null) });

function createScreenApi(): LifeManagerApi {
  const api = createFakeApi();
  const parts = {
    system: quiet({ hostname: async () => 'TEST-PC' }),
    drive: quiet({ status: async () => ({ connected: false, email: null, lastPushedAt: null, lastPulledAt: null }), getSyncState: async () => ({ phase: 'off', message: null, lastSyncedAt: null }) }),
    backup: quiet({ list: async () => [] }),
    storage: quiet({ usage: async () => ({ parts: [{ id: 'database', bytes: 2048 }], unusedBytes: 0 }) }),
    updates: quiet({ status: async () => ({ current: '1.0.0', latest: null, phase: 'idle', error: null }) }),
    ...Object.fromEntries(['dialog', 'media', 'news', 'entertainment', 'earningWays', 'jobs', 'food', 'ai'].map((name) => [name, quiet()])),
  };
  return { ...api, ...parts } as unknown as LifeManagerApi;
}

const now = new Date();
const days = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString();
const row = (fields: object) => Object.defineProperties({ id: newId(), createdAt: days(-3), updatedAt: days(-1), deletedAt: null }, Object.getOwnPropertyDescriptors(fields));
const ROWS: Record<string, object[]> = {
  goals: [row({ id: 'g', title: 'Test goal', type: 'long-term', status: 'active', progressPct: 40, targetDate: days(30) })],
  milestones: [row({ goalId: 'g', title: 'First step', completed: 1 })],
  tasks: [
    row({ title: 'Late task', status: 'todo', priority: 'high', dueDate: days(-2), linkedGoalId: 'g', assignedWatchlist: 1 }),
    row({ title: 'Quick task', status: 'done', priority: 'low', completedAt: days(-1), assignedWatchlist: 0 }),
  ],
  events: [row({ title: 'Weekly call', startAt: days(1), allDay: 0, color: 'blue', repeat: 'weekly' })],
  birthdays: [row({ name: 'Sample Friend', month: 2, day: 29, year: 2000 })],
  savingsEntries: [row({ amount: 500, type: 'add', date: days(-2) }), row({ amount: 80, type: 'expense', date: days(-1) })],
  wishlistItems: [row({ title: 'Desk', category: 'other', priority: 'want', estimatedCost: null, status: 'planned' })],
  books: [row({ title: 'A book', bookmarkPage: 5, pageCount: 100, status: 'reading', tags: 'a, b' })],
  videos: [row({ title: 'A video', url: 'https://example.com', kind: 'video', status: 'to-watch' })],
  webLinks: [row({ title: 'A link', url: 'https://example.com', status: 'to-explore', readLength: 'short' })],
  entertainment: [row({ title: 'A film', type: 'movie', status: 'considering' })],
  earningWays: [row({ title: 'Tutoring', category: 'freelance', status: 'idea', source: 'user' })],
  jobSearches: [row({ id: 'j', label: 'Analyst', keywords: 'security', prompt: '' })],
  jobListings: [row({ searchId: 'j', title: 'Analyst', company: 'Example', url: 'https://example.com', source: 'RemoteOK' })],
  newsCategories: [row({ id: 'n', type: 'custom', name: 'Security' })],
  newsItems: [row({ categoryId: 'n', title: 'Headline', summary: 'Text', url: 'https://example.com', source: 'Example' })],
  exercises: [row({ name: 'Running', daysOfWeek: '0,1,2,3,4,5,6', durationMinutes: 20 })],
  bodyMetrics: [row({ date: days(-7), weight: 70, unit: 'kg' }), row({ date: days(0), weight: 69, unit: 'kg' })],
  habits: [row({ title: 'Read', color: 'blue', daysOfWeek: '0,1,2,3,4,5,6' })],
  inboxItems: [row({ text: 'Something' })],
  notes: [row({ title: 'A note', body: '# Hi', pinned: 0 })],
  people: [row({ name: 'Someone', contactEveryDays: 7 })],
  bills: [row({ name: 'Internet', amount: 10, cycle: 'monthly', nextDate: days(3).slice(0, 10), anchorDay: 5, remindDays: 3, active: 1 })],
  mindMaps: [row({ title: 'A map', data: '{}' })],
  timeTables: [row({ id: 'default', name: 'Normal routine' })],
  daySchedules: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => row({ tableId: 'default', dayOfWeek, wakeTime: '07:00', sleepTime: '23:00' })),
  timeSlots: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => row({ tableId: 'default', dayOfWeek, startTime: '09:00', endTime: '10:00', label: 'Work', color: 'blue' })),
};

/** Something each section must show when there is data. */
const titles: Record<string, string> = {
  goals: 'Test goal',
  calendar: 'Weekly call',
  library: 'A book',
  news: 'Headline',
  entertainment: 'A film',
  earningWays: 'Tutoring',
  jobs: 'Analyst',
  money: 'Internet',
  habits: 'Read',
  inbox: 'Something',
  notes: 'A note',
  people: 'Someone',
  mindMaps: 'A map',
  timeTable: 'Work',
  health: 'Running',
};

let api: LifeManagerApi;
beforeEach(async () => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  api = createScreenApi();
  (window as unknown as { api: LifeManagerApi }).api = api;
  await useSettingsStore.getState().setPref('welcomed', true);
  useFeedbackStore.setState({ toasts: [], confirmRequest: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Stores outlive a test, so those already loaded have to read again. */
const start = async (app: JSX.Element) => {
  await refreshLoadedStores();
  render(app);
};
const fill = async () => {
  for (const [table, rows] of Object.entries(ROWS)) for (const r of rows) await api.db.create(table, structuredClone(r));
};
const labelOf = (id: Parameters<typeof sectionMeta>[0]) => sectionMeta(id).label;
const settled = async () => {
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(screen.queryByText('This section hit a problem')).toBeNull();
};
const click = (element: HTMLElement) => fireEvent.click(element);

describe.each([
  ['with nothing in it', async () => {}],
  ['with things in it', fill],
])('every section opens %s', (_name, prepare) => {
  it('on the computer', async () => {
    await prepare();
    await start(<DesktopApp />);
    const sidebar = await screen.findByRole('navigation');
    for (const id of [...TOGGLEABLE_SECTIONS, 'settings' as const]) {
      const button = within(document.querySelector('aside') ?? sidebar).queryByRole('button', { name: labelOf(id) });
      if (!button) {
        expect(useSettingsStore.getState().enabledSections[id as never], id).toBe(false); // switched off by default
        continue;
      }
      click(button);
      const shown = titles[id];
      if (shown && prepare === fill) await within(document.querySelector('main')!).findAllByText(new RegExp(shown), {}, { timeout: 8000 });
      await waitFor(() => expect(within(document.querySelector('main')!).getAllByRole('heading').length, id).toBeGreaterThan(0), { timeout: 8000 });
      await settled();
    }
  }, 60_000);

  it('on the phone', async () => {
    await prepare();
    await start(<PhoneApp />);
    const tab = async (name: string) => click(within(await screen.findByRole('navigation')).getByRole('button', { name }));
    for (const id of MOBILE_SECTIONS) {
      await tab('More');
      const tile = within(document.querySelector('main') ?? document.body).queryAllByRole('button', { name: new RegExp(`^${labelOf(id)}`) })[0];
      if (tile) click(tile);
      else await tab(labelOf(id));
      await settled();
      expect(document.body.textContent, id).toContain((prepare === fill && titles[id]) || labelOf(id));
    }
  }, 60_000);
});

describe('everyday things', () => {
  const open = async (label: string) => click(within(await screen.findByRole('complementary')).getByRole('button', { name: label }));

  it('a goal can be added, and is saved', async () => {
    await start(<DesktopApp />);
    await open('Goals');
    click((await screen.findAllByRole('button', { name: /New goal/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Learn to sail' } });
    fireEvent.submit(dialog.querySelector('form') ?? dialog);
    if (!dialog.querySelector('form')) click(within(dialog).getByRole('button', { name: /Create|Save|Add/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getAllByText('Learn to sail').length).toBeGreaterThan(0);
    expect(await api.db.list('goals')).toMatchObject([{ title: 'Learn to sail', status: 'active' }]);
  });

  it('every + in Savings opens its form while the list is still empty', async () => {
    await start(<DesktopApp />);
    await open('Savings');
    for (const [button, title] of [
      ['New saving target', 'New saving target'],
      ['New bill', 'New bill'],
      ['New loan', 'New loan'],
      [/Wishlist item/, /wishlist/i],
      [/Add \/ Expense/, /./],
    ] as const) {
      click((await screen.findAllByRole('button', { name: button }))[0]);
      const dialog = await screen.findByRole('dialog', { name: title });
      click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });

  it('lent money typed into Quick Add becomes a loan with a return date', async () => {
    await start(<DesktopApp />);
    useQuickAddStore.getState().openQuickAdd({ text: 'lent Ali 500 until tomorrow' });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('To')).toHaveProperty('value', 'Ali');
    fireEvent.submit(dialog.querySelector('form')!);
    await waitFor(async () => expect(await api.db.list('loans')).toMatchObject([{ person: 'Ali', direction: 'lent', amount: 500, dueDate: expect.stringMatching(/^\d{4}-/), settledAt: null }]));
    expect(await api.db.list('savingsEntries')).toHaveLength(0);
  });

  it('a deleted thought comes back with Undo', async () => {
    await api.db.create('inboxItems', row({ id: 'i', text: 'Buy a kite' }));
    await start(<DesktopApp />);
    await open('Inbox');
    await screen.findByText('Buy a kite');
    click(within(document.querySelector('main')!).getByRole('button', { name: 'Delete' }));
    click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await api.db.list('inboxItems')).toHaveLength(1));
    await screen.findByText('Buy a kite');
  });

  it('a section that breaks says so, copies the details, and leaves the rest working', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void written.push(text) } });
    // React reports a caught error here as well.
    const quietly = vi.spyOn(console, 'error').mockImplementation(() => {});
    await api.db.create('inboxItems', row({ text: 'Still here' }));
    const broken = row({
      data: '{}',
      get title() {
        throw new Error('Broken map');
      },
    });
    const list = api.db.list;
    api.db.list = (async (table: string) => (table === 'mindMaps' ? [broken] : list(table))) as typeof list;
    await start(<DesktopApp />);
    await open('Mind Maps');
    await screen.findByText('This section hit a problem');
    click(screen.getByRole('button', { name: /Copy error details/ }));
    await waitFor(() => expect(written[0]).toContain('Broken map'));
    await open('Inbox');
    await screen.findByText('Still here');
    quietly.mockRestore();
  });
});
