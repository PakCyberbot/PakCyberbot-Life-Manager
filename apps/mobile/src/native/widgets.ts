import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getApi, loadReminderData, useLockStore, useQuickAddStore } from '@life-manager/core';
import { buildWidgetData } from '@life-manager/shared';
import type { MobileScreenId } from '../navigation';

/** android/.../WidgetsPlugin.java; the drawing is in LifeWidgets.java. */
const Widgets = registerPlugin<{
  setData(options: { json: string }): Promise<void>;
  addListener(event: 'open', listener: (event: { target: string }) => void): Promise<PluginListenerHandle>;
}>('Widgets');

const db = { list: (table: string) => getApi().db.list<unknown>(table), getSetting: (key: string) => getApi().settings.get(key) };

export async function updateWidgets(): Promise<void> {
  // With the app locked, the home screen mustn't show what's in it.
  if (useLockStore.getState().enabled) return Widgets.setData({ json: '{"locked":true}' });
  const data = await loadReminderData(db);
  const off = ((await getApi().settings.get('disabledSections')) ?? '').split(',');
  await Widgets.setData({
    json: JSON.stringify(buildWidgetData({ ...data, tasks: off.includes('goals') ? [] : data.tasks, slots: off.includes('timeTable') ? [] : data.slots }, new Date())),
  });
}

/** Call once. What was tapped on a widget arrives here, also when that started the app. */
export function startWidgets(open: (screen: MobileScreenId) => void) {
  void Widgets.addListener('open', ({ target }) => {
    if (target === 'quickAdd') useQuickAddStore.getState().openQuickAdd();
    else if (target === 'timeTable' || target === 'dashboard') open(target);
  });
  useLockStore.subscribe((now, before) => {
    if (now.enabled !== before.enabled) void updateWidgets().catch(() => {});
  });
}
