import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIME_TABLE_ID } from '@life-manager/shared';
import { createFakeApi } from '@test-utils/fakeApi';
import { useTimeTableStore } from './useTimeTableStore';
import { useTaskSlotLinksStore } from './useTaskSlotLinksStore';

beforeEach(() => {
  (globalThis as unknown as { window: { api: ReturnType<typeof createFakeApi> } }).window.api = createFakeApi();
  useTimeTableStore.setState({ tables: [], activeTableId: DEFAULT_TIME_TABLE_ID, schedules: [], slots: [], loaded: false });
  useTaskSlotLinksStore.setState({ links: [], loading: false, loaded: false });
});

describe('useTimeTableStore — removeSlot cleans up its task links', () => {
  it('deleting a slot removes every task link pointing at it', async () => {
    useTimeTableStore.setState({
      slots: [
        {
          id: 'slot-1',
          tableId: DEFAULT_TIME_TABLE_ID,
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          label: 'Deep work',
          notes: null,
          color: 'blue',
          createdAt: '',
          updatedAt: '',
          deletedAt: null,
        },
      ],
    });
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-2', 'slot-1');

    await useTimeTableStore.getState().removeSlot('slot-1');

    expect(useTimeTableStore.getState().slots).toHaveLength(0);
    expect(useTaskSlotLinksStore.getState().links).toHaveLength(0);
  });

  it('deleting one slot never touches links pointing at a different slot', async () => {
    useTimeTableStore.setState({
      slots: [
        { id: 'slot-1', tableId: DEFAULT_TIME_TABLE_ID, dayOfWeek: 1, startTime: '09:00', endTime: '10:00', label: 'A', notes: null, color: 'blue', createdAt: '', updatedAt: '', deletedAt: null },
        { id: 'slot-2', tableId: DEFAULT_TIME_TABLE_ID, dayOfWeek: 2, startTime: '09:00', endTime: '10:00', label: 'B', notes: null, color: 'blue', createdAt: '', updatedAt: '', deletedAt: null },
      ],
    });
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'slot-2');

    await useTimeTableStore.getState().removeSlot('slot-1');

    const remaining = useTaskSlotLinksStore.getState().links;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].slotId).toBe('slot-2');
  });
});

describe('useTimeTableStore — removeTable cleans up every one of its slots\' task links', () => {
  it('deleting a whole routine/table removes the task links for all of its slots at once', async () => {
    const otherTableId = 'holiday-routine';
    useTimeTableStore.setState({
      tables: [
        { id: DEFAULT_TIME_TABLE_ID, name: 'Normal routine', createdAt: '', updatedAt: '', deletedAt: null },
        { id: otherTableId, name: 'Holiday', createdAt: '', updatedAt: '', deletedAt: null },
      ],
      activeTableId: DEFAULT_TIME_TABLE_ID,
      schedules: [],
      slots: [
        { id: 'holiday-slot-1', tableId: otherTableId, dayOfWeek: 1, startTime: '09:00', endTime: '10:00', label: 'Relax', notes: null, color: 'blue', createdAt: '', updatedAt: '', deletedAt: null },
        { id: 'holiday-slot-2', tableId: otherTableId, dayOfWeek: 2, startTime: '09:00', endTime: '10:00', label: 'Relax more', notes: null, color: 'blue', createdAt: '', updatedAt: '', deletedAt: null },
        { id: 'normal-slot-1', tableId: DEFAULT_TIME_TABLE_ID, dayOfWeek: 1, startTime: '09:00', endTime: '10:00', label: 'Work', notes: null, color: 'blue', createdAt: '', updatedAt: '', deletedAt: null },
      ],
    });
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'holiday-slot-1');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-1', 'holiday-slot-2');
    await useTaskSlotLinksStore.getState().linkTaskToSlot('task-2', 'normal-slot-1');

    await useTimeTableStore.getState().removeTable(otherTableId);

    expect(useTimeTableStore.getState().tables.find((t) => t.id === otherTableId)).toBeUndefined();
    const remaining = useTaskSlotLinksStore.getState().links;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].slotId).toBe('normal-slot-1');
  });

  it('the default table can never be removed', async () => {
    useTimeTableStore.setState({
      tables: [{ id: DEFAULT_TIME_TABLE_ID, name: 'Normal routine', createdAt: '', updatedAt: '', deletedAt: null }],
    });

    await useTimeTableStore.getState().removeTable(DEFAULT_TIME_TABLE_ID);

    expect(useTimeTableStore.getState().tables).toHaveLength(1);
  });
});
