import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { computeTotalSavings, useMoneyStore } from './useMoneyStore';

beforeEach(() => {
  (globalThis as unknown as { window: { api: ReturnType<typeof createFakeApi> } }).window.api = createFakeApi();
  useMoneyStore.setState({ entries: [], wishlist: [], loading: false, loaded: false });
});

describe('computeTotalSavings', () => {
  it('is the signed sum of every entry (add adds, expense subtracts)', () => {
    expect(
      computeTotalSavings([
        { id: '1', amount: 100, type: 'add', date: '', note: null, createdAt: '', updatedAt: '', deletedAt: null },
        { id: '2', amount: 30, type: 'expense', date: '', note: null, createdAt: '', updatedAt: '', deletedAt: null },
      ])
    ).toBe(70);
  });

  it('is 0 for no entries', () => {
    expect(computeTotalSavings([])).toBe(0);
  });
});

describe('useMoneyStore — wishlist purchase/undo', () => {
  it('marking an item "done" with a cost deducts it from savings via a linked expense entry', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'New laptop', category: 'purchase', priority: 'want', estimatedCost: 1200 });
    const item = useMoneyStore.getState().wishlist[0];

    await useMoneyStore.getState().setWishlistStatus(item.id, 'done');

    const updated = useMoneyStore.getState().wishlist.find((w) => w.id === item.id)!;
    expect(updated.status).toBe('done');
    expect(updated.purchaseEntryId).not.toBeNull();
    const entry = useMoneyStore.getState().entries.find((e) => e.id === updated.purchaseEntryId);
    expect(entry).toBeDefined();
    expect(entry!.amount).toBe(1200);
    expect(entry!.type).toBe('expense');
  });

  it('un-doing "done" (back to planned) reverses the deduction — removes the linked entry', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'New laptop', category: 'purchase', priority: 'want', estimatedCost: 1200 });
    const item = useMoneyStore.getState().wishlist[0];
    await useMoneyStore.getState().setWishlistStatus(item.id, 'done');
    const purchaseEntryId = useMoneyStore.getState().wishlist.find((w) => w.id === item.id)!.purchaseEntryId;

    await useMoneyStore.getState().setWishlistStatus(item.id, 'planned');

    const updated = useMoneyStore.getState().wishlist.find((w) => w.id === item.id)!;
    expect(updated.status).toBe('planned');
    expect(updated.purchaseEntryId).toBeNull();
    expect(useMoneyStore.getState().entries.some((e) => e.id === purchaseEntryId)).toBe(false);
  });

  it('cancelling a "done" item also reverses the deduction, not just un-planning', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'Trip', category: 'trip', priority: 'want', estimatedCost: 500 });
    const item = useMoneyStore.getState().wishlist[0];
    await useMoneyStore.getState().setWishlistStatus(item.id, 'done');

    await useMoneyStore.getState().setWishlistStatus(item.id, 'cancelled');

    const updated = useMoneyStore.getState().wishlist.find((w) => w.id === item.id)!;
    expect(updated.status).toBe('cancelled');
    expect(updated.purchaseEntryId).toBeNull();
    expect(computeTotalSavings(useMoneyStore.getState().entries)).toBe(0);
  });

  it('marking "done" with no cost set deducts nothing — no phantom expense entry', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'Someday idea', category: 'other', priority: 'want', estimatedCost: null });
    const item = useMoneyStore.getState().wishlist[0];

    await useMoneyStore.getState().setWishlistStatus(item.id, 'done');

    const updated = useMoneyStore.getState().wishlist.find((w) => w.id === item.id)!;
    expect(updated.status).toBe('done');
    expect(updated.purchaseEntryId).toBeNull();
    expect(useMoneyStore.getState().entries).toHaveLength(0);
  });

  it('editing the cost of an already-"done" item keeps the linked transaction in sync', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'Phone', category: 'purchase', priority: 'need', estimatedCost: 800 });
    const item = useMoneyStore.getState().wishlist[0];
    await useMoneyStore.getState().setWishlistStatus(item.id, 'done');

    await useMoneyStore.getState().editWishlistItem(item.id, { title: 'Phone', category: 'purchase', priority: 'need', estimatedCost: 650 });

    const updated = useMoneyStore.getState().wishlist.find((w) => w.id === item.id)!;
    const entry = useMoneyStore.getState().entries.find((e) => e.id === updated.purchaseEntryId)!;
    expect(entry.amount).toBe(650);
  });

  it('defaults a new wishlist item to the priority passed in (Needs vs Wants)', async () => {
    await useMoneyStore.getState().addWishlistItem({ title: 'Groceries budget', category: 'other', priority: 'need' });
    await useMoneyStore.getState().addWishlistItem({ title: 'New headphones', category: 'purchase', priority: 'want' });

    const [need, want] = useMoneyStore.getState().wishlist.slice().reverse();
    expect(need.priority).toBe('need');
    expect(want.priority).toBe('want');
  });
});
