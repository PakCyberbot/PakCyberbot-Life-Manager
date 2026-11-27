import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeApi } from '@test-utils/fakeApi';
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';

beforeEach(() => {
  (globalThis as unknown as { window: { api: ReturnType<typeof createFakeApi> } }).window.api = createFakeApi();
  useTaskSlotLinksStore.setState({ links: [], loading: false, loaded: false });
});

describe('useTaskSlotLinksStore', () => {
  it('links a task to a slot', async () => {
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');

    const links = useTaskSlotLinksStore.getState().links;
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ taskId: 'task-1', slotId: 'slot-1' });
  });

  it('does not create a duplicate row for the same task+slot pair', async () => {
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');

    expect(useTaskSlotLinksStore.getState().links).toHaveLength(1);
  });

  it('allows the same task to link to multiple different slots (many-to-many)', async () => {
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-monday');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-tuesday');

    expect(useTaskSlotLinksStore.getState().links).toHaveLength(2);
  });

  it('unlinkTaskFromSlot removes exactly that one link', async () => {
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-2', 'slot-1');
    const [linkToRemove] = useTaskSlotLinksStore.getState().links;

    await useTaskSlotLinksStore.getState().unlinkTaskFromSlot(linkToRemove.id);

    const remaining = useTaskSlotLinksStore.getState().links;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].taskId).toBe('task-2');
  });

  it('removeLinksForTask clears every link for that task, leaving others\' links untouched', async () => {
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-monday');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-tuesday');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-2', 'slot-monday');

    await useTaskSlotLinksStore.getState().removeLinksForTask('task-1');

    const remaining = useTaskSlotLinksStore.getState().links;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].taskId).toBe('task-2');
  });

  it('removeLinksForSlot clears every link for that slot, leaving other slots\' links untouched', async () => {
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-2', 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-2');

    await useTaskSlotLinksStore.getState().removeLinksForSlot('slot-1');

    const remaining = useTaskSlotLinksStore.getState().links;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].slotId).toBe('slot-2');
  });
});
