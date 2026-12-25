import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import type { Bill } from '@life-manager/shared';
import { addUsualAreas, payBill, useAreasStore, useBillsStore, useDailyLogsStore, useReviewsStore } from './plannerStores';
import { useMoneyStore } from './useMoneyStore';
import { useTrashStore } from './useTrashStore';

let api: ReturnType<typeof createFakeApi>;
beforeEach(() => {
  api = createFakeApi();
  (globalThis as unknown as { window: { api: typeof api } }).window.api = api;
  useDailyLogsStore.setState({ doneByRef: {}, loaded: true });
  useReviewsStore.setState({ reviews: [], loaded: true });
  useAreasStore.setState({ items: [], loaded: true });
  useBillsStore.setState({ items: [], loaded: true });
  useMoneyStore.setState({ entries: [], wishlist: [], loaded: true });
});

it('quick taps on a habit end up as the last one, in a single row', async () => {
  const { setDone, fetch } = useDailyLogsStore.getState();
  await Promise.all([setDone('h', '2026-03-11', true), setDone('h', '2026-03-11', false), setDone('h', '2026-03-11', true)]);
  expect(await api.db.list('dailyLogs')).toHaveLength(1);
  await fetch();
  expect([...useDailyLogsStore.getState().doneByRef.h]).toEqual(['2026-03-11']);
});

it('saving two fields of a new review at once keeps both, in one row', async () => {
  const { save, fetch } = useReviewsStore.getState();
  await Promise.all([save('day', '2026-03-11', { wentWell: 'a' }), save('day', '2026-03-11', { improve: 'b' })]);
  await fetch();
  expect(useReviewsStore.getState().reviews).toMatchObject([{ id: 'day:2026-03-11', wentWell: 'a', improve: 'b', topThree: '[]' }]);
});

it('the usual areas are added once, and a deleted one comes back', async () => {
  await addUsualAreas();
  await useAreasStore.getState().remove('area-health');
  await addUsualAreas();
  expect(useAreasStore.getState().items).toHaveLength(5);
  expect(await api.db.listDeleted('lifeAreas')).toHaveLength(0);
});

describe('bills', () => {
  it('paying moves the date on and records the expense only when asked', async () => {
    const bill = await useBillsStore.getState().add({ name: 'Net', amount: 20, cycle: 'monthly', nextDate: '2026-01-31', anchorDay: 31, remindDays: 3, active: 1 });
    await payBill(bill, false);
    expect(useMoneyStore.getState().entries).toHaveLength(0);
    await payBill(useBillsStore.getState().items[0], true);
    expect((useBillsStore.getState().items[0] as Bill).nextDate).toBe('2026-03-31');
    expect(useMoneyStore.getState().entries).toMatchObject([{ amount: 20, type: 'expense', note: 'Net' }]);
  });
  it('a deleted bill can be restored from Trash', async () => {
    const bill = await useBillsStore.getState().add({ name: 'Net', amount: 20, cycle: 'monthly', nextDate: '2026-01-31', anchorDay: 31, remindDays: 3, active: 1 });
    await useBillsStore.getState().remove(bill.id);
    await useTrashStore.getState().fetchTrash();
    expect(useTrashStore.getState().items).toMatchObject([{ kind: 'Bill', label: 'Net' }]);
    await useTrashStore.getState().restore('bills', bill.id);
    expect(await api.db.list('bills')).toHaveLength(1);
  });
});
