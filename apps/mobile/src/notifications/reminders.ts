// Hands Android the coming weeks of reminders. Everything is replaced at once whenever data changes
// and at every start, which is also what carries repeating ones forward.

import { LocalNotifications, type LocalNotificationSchema, type Weekday } from '@capacitor/local-notifications';
import { getApi, loadReminderChoices, loadReminderData, prefSettingKey, useSettingsStore, useTasksStore, type ReminderSwitches } from '@life-manager/core';
import { updateWidgets } from '../native/widgets';
import { addDaysKey, noticesBetween, tableOn, toLocalDateKey, type Notice, type ToggleableSectionId } from '@life-manager/shared';

const SOURCE = 'reminder';
const SNOOZED = 'snoozedReminder';
/** What earlier versions tagged theirs with; cleared so they don't ring twice. */
const OLD_SOURCES = ['timeTable', 'calendarEvent'];

const DAYS_AHEAD = 60;
const SLOT_DAYS_AHEAD = 14;
/** Android allows an app 500 waiting alarms. */
const MAX_SCHEDULED = 300;
const SNOOZE_MINUTES = 15;

// Android only honours a sound that belongs to the channel, and a channel can't be changed once made.
const EVENT_CHANNEL = 'calendarEvents';

/** Android wants a number; the same text always gives the same one, so rescheduling replaces. */
function idFor(text: string): number {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = (hash * 33) ^ text.charCodeAt(i);
  return Math.abs(hash) % 0x7fffffff;
}

const db = { list: (table: string) => getApi().db.list<unknown>(table), getSetting: (key: string) => getApi().settings.get(key) };

async function cancel(sources: string[]) {
  const { notifications } = await LocalNotifications.getPending();
  const ours = notifications.filter((n) => sources.includes(n.extra?.source));
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
}

// Never exact: an exact alarm needs a separate "Alarms & reminders" permission, and asking for one
// without it silently opens Android's settings and never returns.
function toNotification(n: Notice, schedule: LocalNotificationSchema['schedule'], id = n.key): LocalNotificationSchema {
  return {
    id: idFor(id),
    title: n.title,
    body: n.body,
    ...(n.kind === 'events' || n.kind === 'appointments' ? { channelId: EVENT_CHANNEL } : {}),
    actionTypeId: n.isTask ? 'task' : 'plain',
    extra: { source: SOURCE, notice: { ...n, at: undefined } },
    isExactNotification: false,
    schedule: { ...schedule, allowWhileIdle: true },
  };
}

async function scheduleAll(): Promise<void> {
  const { on, hour } = await loadReminderChoices(db, 'remindersMobile');
  if (!Object.values(on).some(Boolean)) return cancel([SOURCE, SNOOZED, ...OLD_SOURCES]);
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;

  const data = await loadReminderData(db);
  const now = new Date();
  const ahead = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const notifications = noticesBetween(data, now, ahead(DAYS_AHEAD), { ...on, slots: false }, hour).map((n) => toNotification(n, { at: n.at }));

  if (on.slots) {
    const today = toLocalDateKey(now);
    const lastDay = addDaysKey(today, SLOT_DAYS_AHEAD);
    const switchesSoon = data.tables.some((t) => t.autoFrom && t.autoTo && t.autoFrom <= lastDay && t.autoTo >= today);
    if (switchesSoon) {
      // The routine changes within days, so each day gets the slots of the one it will follow.
      const none = Object.fromEntries(Object.keys(on).map((k) => [k, false])) as ReminderSwitches;
      for (const n of noticesBetween(data, now, ahead(SLOT_DAYS_AHEAD), { ...none, slots: true }, hour)) notifications.push(toNotification(n, { at: n.at }));
    } else {
      // The same week over and over: keeps coming even if the app isn't opened for a month.
      const table = tableOn(data.tables, data.usualTableId, data.skippedAutoTable, today);
      for (const s of data.slots.filter((s) => s.tableId === table)) {
        const [hourOfDay, minute] = s.startTime.split(':').map(Number);
        const notice = { key: `slot:${s.id}`, kind: 'slots', title: s.label, body: s.notes?.trim() || `Until ${s.endTime}`, section: 'timeTable', refId: s.id } as Omit<Notice, 'at'> as Notice;
        notifications.push(toNotification(notice, { on: { weekday: (s.dayOfWeek + 1) as Weekday, hour: hourOfDay, minute } }));
      }
    }
  }

  // Soonest first, so the limit only ever drops what's furthest away; weekly slots always stay.
  notifications.sort((a, b) => (a.schedule?.at?.getTime() ?? 0) - (b.schedule?.at?.getTime() ?? 0));
  await cancel([SOURCE, ...OLD_SOURCES]);
  if (notifications.length) await LocalNotifications.schedule({ notifications: notifications.slice(0, MAX_SCHEDULED) });
}

let queue: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Call after anything that could change a reminder or a widget. Waits for a burst of edits to end. */
export function rescheduleReminders(delayMs = 2000) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    queue = queue
      .then(scheduleAll)
      .catch((err) => console.error('[reminders]', err))
      .then(updateWidgets)
      .catch((err) => console.error('[widgets]', err));
  }, delayMs);
}

export async function askToNotify(): Promise<boolean> {
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}

/** Earlier versions had two switches of their own; carry over what the user had chosen. */
async function adoptOldSwitches() {
  if (await getApi().settings.get(prefSettingKey('remindersMobile'))) return;
  const [slots, events] = await Promise.all(['mobileTimeTableNotifications', 'mobileCalendarNotifications'].map((k) => getApi().settings.get(k)));
  if (slots !== 'on' && events !== 'on') return;
  const { prefs, setPref } = useSettingsStore.getState();
  await setPref('remindersMobile', { ...prefs.remindersMobile, slots: slots === 'on', events: events === 'on' });
}

async function handleAction(actionId: string, notice: Notice | undefined, open: (section: ToggleableSectionId, refId: string) => void) {
  if (!notice) return;
  if (actionId === 'snooze') {
    const snoozed = toNotification(notice, { at: new Date(Date.now() + SNOOZE_MINUTES * 60_000) }, `${notice.key}:snoozed`);
    await LocalNotifications.schedule({ notifications: [{ ...snoozed, extra: { ...snoozed.extra, source: SNOOZED } }] });
  } else if (actionId === 'done') {
    const tasks = useTasksStore.getState();
    if (!tasks.loaded) await tasks.fetchTasks();
    await useTasksStore.getState().setStatus(notice.refId, 'done');
  } else open(notice.section, notice.refId);
}

/** Call once, when the app starts and its settings are loaded. */
export async function startReminders(open: (section: ToggleableSectionId, refId: string) => void) {
  await LocalNotifications.addListener('localNotificationActionPerformed', ({ actionId, notification }) => {
    void handleAction(actionId, notification.extra?.notice, open);
  });
  const snooze = { id: 'snooze', title: `Snooze ${SNOOZE_MINUTES} min` };
  await LocalNotifications.registerActionTypes({
    types: [
      { id: 'task', actions: [{ id: 'done', title: 'Done' }, snooze] },
      { id: 'plain', actions: [snooze] },
    ],
  });
  await LocalNotifications.createChannel({
    id: EVENT_CHANNEL,
    name: 'Calendar events',
    description: 'Reminders for events and appointments.',
    importance: 4,
    vibration: true,
    sound: 'calendar_beep.wav',
  });
  await adoptOldSwitches();
  rescheduleReminders(0);
}
