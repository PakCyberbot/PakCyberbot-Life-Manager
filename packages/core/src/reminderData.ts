// Everything reminders are worked out from, read straight from a database so it works with no screen
// open: in the desktop app's background and when the phone app starts.

import type { ReminderData, ReminderKind, ToggleableSectionId } from '@life-manager/shared';
import { REMINDER_KINDS } from '@life-manager/shared';
import { prefSettingKey, readPref, type ReminderSwitches } from './prefs';
import { ACTIVE_TABLE_SETTING_KEY, SKIPPED_AUTO_TABLE_SETTING_KEY } from './timeTableKeys';

interface Source {
  list: (table: string) => unknown[] | Promise<unknown[]>;
  getSetting: (key: string) => string | null | Promise<string | null>;
}

export async function loadReminderData(db: Source): Promise<ReminderData> {
  const list = async <T>(table: string) => (await db.list(table)) as T[];
  return {
    events: await list('events'),
    slots: await list('timeSlots'),
    tables: await list('timeTables'),
    usualTableId: await db.getSetting(ACTIVE_TABLE_SETTING_KEY),
    skippedAutoTable: await db.getSetting(SKIPPED_AUTO_TABLE_SETTING_KEY),
    tasks: await list('tasks'),
    goals: await list('goals'),
    appointments: await list('doctorAppointments'),
    birthdays: await list('birthdays'),
    bills: await list('bills'),
    loans: await list('loans'),
    people: await list('people'),
  };
}

/** The user's choices, with every reminder of a switched-off section off. */
export async function loadReminderChoices(db: Source, platform: 'remindersDesktop' | 'remindersMobile'): Promise<{ on: ReminderSwitches; hour: number }> {
  const chosen = readPref(platform, await db.getSetting(prefSettingKey(platform)));
  const hour = readPref('reminderHour', await db.getSetting(prefSettingKey('reminderHour')));
  const offSections = new Set(((await db.getSetting('disabledSections')) ?? '').split(',') as ToggleableSectionId[]);
  const on = Object.fromEntries(REMINDER_KINDS.map((k) => [k.id, chosen[k.id] && !offSections.has(k.section)])) as Record<ReminderKind, boolean>;
  return { on, hour };
}
