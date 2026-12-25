// Windows notifications. The day's reminders are worked out ahead and checked every few seconds
// against the clock, so nothing is lost when a timer runs late or the computer was asleep.

import { Notification } from 'electron';
import { loadReminderChoices, loadReminderData } from '@life-manager/core/src/reminderData';
import { noticesBetween, type Notice } from '@life-manager/shared';
import type { DeviceSettingsFile } from './deviceSettings';

const CHECK_EVERY_MS = 10_000;
const PLAN_AHEAD_MS = 24 * 60 * 60_000;
const REPLAN_AFTER_MS = 60 * 60_000;
/** Longer than this since the last check means the app was closed or the computer asleep. */
const GAP_MS = 3 * 60_000;

/** What's worth saying late: not a time slot, nor an event that has already begun. */
export function worthCatchingUp(missed: Notice[], now: Date): Notice[] {
  return missed.filter((n) => n.kind !== 'slots' && !(n.kind === 'events' && n.key.endsWith(':0') && now.getTime() - n.at.getTime() > 15 * 60_000));
}

export function createReminders(
  db: { list: (table: string) => unknown[]; getSetting: (key: string) => string | null },
  device: DeviceSettingsFile,
  open: (notice: Notice | null) => void
) {
  let plan: Notice[] = [];
  let plannedAt = 0;
  let checking = false;
  // Notifications are garbage collected with their click handler unless something holds them.
  const showing = new Set<Notification>();

  const show = (title: string, body: string, notice: Notice | null) => {
    const n = new Notification({ title, body });
    showing.add(n);
    n.on('click', () => open(notice));
    n.on('close', () => showing.delete(n));
    n.show();
  };

  async function check() {
    if (checking || !Notification.isSupported()) return;
    checking = true;
    try {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const last = device.get().lastReminderCheck ? new Date(device.get().lastReminderCheck!) : now;
      // A clock set back would otherwise look like time that never passed.
      const from = last > now ? now : last < midnight ? midnight : last;
      if (now.getTime() - plannedAt > REPLAN_AFTER_MS || plannedAt > now.getTime()) {
        const { on, hour } = await loadReminderChoices(db, 'remindersDesktop');
        plan = noticesBetween(await loadReminderData(db), from, new Date(now.getTime() + PLAN_AHEAD_MS), on, hour);
        plannedAt = now.getTime();
      }
      let due = plan.filter((n) => n.at > from && n.at <= now);
      if (now.getTime() - from.getTime() > GAP_MS) due = worthCatchingUp(due, now);
      if (due.length > 3) show(`${due.length} reminders`, due.map((n) => n.title).join(', '), null);
      else for (const n of due) show(n.title, n.body, n);
      device.save({ lastReminderCheck: now.toISOString() });
    } catch (err) {
      console.error('[main] reminders failed:', err);
    } finally {
      checking = false;
    }
  }

  const timer = setInterval(() => void check(), CHECK_EVERY_MS);
  void check();
  return {
    /** Something changed: work the plan out again at the next check. */
    changed: () => (plannedAt = 0),
    stop: () => clearInterval(timer),
  };
}
