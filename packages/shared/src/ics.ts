// Reading and writing .ics, the calendar file every calendar app (Google, Outlook, Apple) understands.

import { parseLocalDate, toLocalDateKey, type Birthday, type CalendarEvent } from './index';
import { eventStart, reminderMinutes, skippedDates, type EventRepeat } from './calendar';
import { addDaysKey } from './planner';

const OWN = '@life-manager';
const FREQ: Record<string, EventRepeat> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' };
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const unescapeText = (s: string) => s.replace(/\\([\\,;nN])/g, (_m, c: string) => (c.toLowerCase() === 'n' ? '\n' : c));
const dayStamp = (key: string) => key.replace(/-/g, '');
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** Lines longer than 75 bytes must be folded, without cutting a character in half. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 74) {
      out += '\r\n ';
      size = 1;
    }
    out += char;
    size += bytes;
  }
  return out;
}

export function eventsToIcs(events: CalendarEvent[], birthdays: Birthday[], now: Date): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PakCyberbot//Life Manager//EN', 'CALSCALE:GREGORIAN'];
  // A repeat has to be written in local time with its zone, or it would shift by an hour with daylight saving.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const localStamp = (d: Date) =>
    `${dayStamp(toLocalDateKey(d))}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
  for (const e of events) {
    const start = eventStart(e);
    if (Number.isNaN(start.getTime())) continue;
    const repeats = !!e.repeat && e.repeat !== 'none';
    lines.push('BEGIN:VEVENT', `UID:${e.id}${OWN}`, `DTSTAMP:${utcStamp(now)}`, `SUMMARY:${escapeText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.allDay) {
      const first = toLocalDateKey(start);
      // The end day isn't included in this format.
      const last = e.endAt ? toLocalDateKey(parseLocalDate(e.endAt)) : first;
      lines.push(`DTSTART;VALUE=DATE:${dayStamp(first)}`, `DTEND;VALUE=DATE:${dayStamp(addDaysKey(last, 1))}`);
    } else {
      const stamp = (name: string, d: Date) => (repeats ? `${name};TZID=${zone}:${localStamp(d)}` : `${name}:${utcStamp(d)}`);
      lines.push(stamp('DTSTART', start));
      if (e.endAt) lines.push(stamp('DTEND', parseLocalDate(e.endAt)));
    }
    if (repeats) {
      let rule = `RRULE:FREQ=${e.repeat!.toUpperCase()}`;
      if (e.repeatUntil) {
        const u = parseLocalDate(e.repeatUntil);
        rule += `;UNTIL=${e.allDay ? dayStamp(e.repeatUntil) : utcStamp(new Date(u.getFullYear(), u.getMonth(), u.getDate(), 23, 59, 59))}`;
      }
      lines.push(rule);
      for (const day of skippedDates(e)) {
        const d = parseLocalDate(day);
        lines.push(
          e.allDay
            ? `EXDATE;VALUE=DATE:${dayStamp(day)}`
            : `EXDATE;TZID=${zone}:${localStamp(new Date(d.getFullYear(), d.getMonth(), d.getDate(), start.getHours(), start.getMinutes()))}`
        );
      }
    }
    for (const minutes of reminderMinutes(e)) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:-PT${minutes}M`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  for (const b of birthdays) {
    const first = `${b.year ?? now.getFullYear()}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`;
    lines.push(
      'BEGIN:VEVENT', `UID:birthday-${b.id}${OWN}`, `DTSTAMP:${utcStamp(now)}`, `SUMMARY:${escapeText(`${b.name}'s birthday`)}`,
      `DTSTART;VALUE=DATE:${dayStamp(first)}`, `DTEND;VALUE=DATE:${dayStamp(addDaysKey(first, 1))}`, 'RRULE:FREQ=YEARLY', 'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export interface ImportedEvent {
  /** Made from the file's own id, so importing the same file again updates instead of duplicating. */
  id: string;
  title: string;
  description: string | null;
  startAt: string;
  endAt: string | null;
  allDay: 0 | 1;
  repeat: EventRepeat;
  repeatUntil: string | null;
  skipDates: string | null;
  /** undefined when the file says nothing about reminders. */
  reminders?: string;
}

export interface IcsImport {
  events: ImportedEvent[];
  /** Titles whose repeat this app can't express; only their first date was read. */
  simplified: string[];
}

interface Prop {
  params: Record<string, string>;
  value: string;
}

function parseLine(line: string): { name: string; prop: Prop } | null {
  const m = line.match(/^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^;:"]*))*):(.*)$/s);
  if (!m) return null;
  const params: Record<string, string> = {};
  for (const p of m[2].match(/;[\w-]+=(?:"[^"]*"|[^;:"]*)/g) ?? []) {
    const eq = p.indexOf('=');
    params[p.slice(1, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: m[1].toUpperCase(), prop: { params, value: m[3] } };
}

/** The moment a wall-clock time in some timezone really is. An unknown zone counts as local time. */
function zonedTime(parts: number[], zone: string): Date {
  const [y, mo, d, h, mi, s] = parts;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  } catch {
    return new Date(y, mo - 1, d, h, mi, s);
  }
  const wanted = Date.UTC(y, mo - 1, d, h, mi, s);
  let guess = wanted;
  // Twice, because the first guess can land on the other side of a clock change.
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(format.formatToParts(new Date(guess)).map((x) => [x.type, Number(x.value)]));
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return new Date(guess);
}

function parseWhen(p: Prop): { date: Date; allDay: boolean } | null {
  const m = p.value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
  if (!m) return null;
  const n = m.slice(1, 7).map((x) => Number(x ?? 0));
  if (!m[4]) return { date: new Date(n[0], n[1] - 1, n[2]), allDay: true };
  if (m[7]) return { date: new Date(Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4], n[5])), allDay: false };
  return { date: p.params.TZID ? zonedTime(n, p.params.TZID) : new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5]), allDay: false };
}

/** "P1DT2H30M" in minutes. */
function durationMinutes(value: string): number | null {
  const m = value.match(/^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/);
  if (!m) return null;
  const minutes = Number(m[2] ?? 0) * 10080 + Number(m[3] ?? 0) * 1440 + Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0);
  return m[1] === '-' ? -minutes : minutes;
}

const REPEAT_STEP: Record<EventRepeat, (d: Date, n: number) => Date> = {
  none: (d) => d,
  daily: (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n),
  weekly: (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n * 7),
  monthly: (d, n) => new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate())),
  yearly: (d, n) => new Date(d.getFullYear() + n, d.getMonth(), d.getDate()),
};

/** Returns null when the text isn't a calendar file. */
export function parseIcs(text: string): IcsImport | null {
  if (!/BEGIN:VCALENDAR/i.test(text)) return null;
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const result: IcsImport = { events: [], simplified: [] };
  /** Single days of a repeating event that were changed on their own: cancelled in the series. */
  const replacedDays = new Map<string, string[]>();

  let current: Map<string, Prop[]> | null = null;
  let alarms: number[] = [];
  let sawAlarm = false;
  let nested: string | null = null;
  for (const line of lines) {
    const parsed = parseLine(line);
    if (!parsed) continue;
    const { name, prop } = parsed;
    const value = prop.value.trim().toUpperCase();
    if (name === 'BEGIN') {
      if (value === 'VEVENT') {
        current = new Map();
        alarms = [];
        sawAlarm = false;
      } else if (current) nested = value;
      continue;
    }
    if (name === 'END') {
      if (value === 'VEVENT' && current) {
        readEvent(current, sawAlarm ? alarms : null);
        current = null;
      }
      nested = null;
      continue;
    }
    if (!current) continue;
    if (nested) {
      if (nested === 'VALARM' && name === 'TRIGGER') {
        sawAlarm = true;
        const minutes = durationMinutes(prop.value.trim());
        if (minutes !== null && minutes <= 0) alarms.push(-minutes);
      }
      continue;
    }
    current.set(name, [...(current.get(name) ?? []), prop]);
  }

  for (const e of result.events) {
    const extra = replacedDays.get(e.id.split('~')[0]);
    if (extra && e.repeat !== 'none') e.skipDates = [...new Set([...(e.skipDates?.split(',') ?? []), ...extra])].join(',');
  }
  return result;

  function readEvent(props: Map<string, Prop[]>, reminders: number[] | null) {
    const text = (name: string) => unescapeText(props.get(name)?.[0].value ?? '').trim();
    const uid = props.get('UID')?.[0].value.trim() ?? '';
    const startProp = props.get('DTSTART')?.[0];
    const start = startProp && parseWhen(startProp);
    if (!start || uid.startsWith('birthday-') && uid.endsWith(OWN)) return;
    const title = text('SUMMARY') || 'Untitled event';
    const baseId = uid.endsWith(OWN) ? uid.slice(0, -OWN.length) : `ics:${uid || `${title}:${startProp.value}`}`;

    const recurrence = props.get('RECURRENCE-ID')?.[0];
    const replaced = recurrence && parseWhen(recurrence);
    if (replaced) replacedDays.set(baseId, [...(replacedDays.get(baseId) ?? []), toLocalDateKey(replaced.date)]);
    if (text('STATUS').toUpperCase() === 'CANCELLED') return;

    const endProp = props.get('DTEND')?.[0];
    let end = endProp ? parseWhen(endProp)?.date ?? null : null;
    const minutes = props.get('DURATION') ? durationMinutes(props.get('DURATION')![0].value.trim()) : null;
    if (!end && minutes) end = new Date(start.date.getTime() + minutes * 60_000);
    // An all-day end isn't included in this format; here it is.
    if (end && start.allDay) end = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);

    const skip = (props.get('EXDATE') ?? []).flatMap((p) =>
      p.value.split(',').map((v) => parseWhen({ params: p.params, value: v })).filter((w) => w !== null).map((w) => toLocalDateKey(w.date))
    );

    const rule = replaced ? {} : Object.fromEntries((props.get('RRULE')?.[0].value ?? '').toUpperCase().split(';').filter(Boolean).map((r) => r.split('=')));
    let repeat: EventRepeat = FREQ[rule.FREQ] ?? 'none';
    let weekdays: number[] = [start.date.getDay()];
    if (rule.FREQ) {
      const byDay: string[] = rule.BYDAY ? rule.BYDAY.split(',') : [];
      const plainDays = byDay.every((d) => DAYS.includes(d));
      const unsupported =
        repeat === 'none' ||
        Number(rule.INTERVAL ?? 1) !== 1 ||
        (byDay.length > 0 && !(plainDays && (repeat === 'weekly' || (repeat === 'daily' && byDay.length === 7)))) ||
        !!rule.BYSETPOS ||
        (!!rule.BYMONTHDAY && !(repeat === 'monthly' || repeat === 'yearly')) ||
        (!!rule.BYMONTHDAY && rule.BYMONTHDAY !== String(start.date.getDate())) ||
        (!!rule.COUNT && byDay.length > 1);
      if (unsupported) {
        repeat = 'none';
        result.simplified.push(title);
      } else if (repeat === 'weekly' && byDay.length > 0) weekdays = byDay.map((d) => DAYS.indexOf(d));
    }
    let until: string | null = null;
    if (repeat !== 'none' && rule.UNTIL) {
      const w = parseWhen({ params: {}, value: rule.UNTIL });
      until = w && toLocalDateKey(w.date);
    } else if (repeat !== 'none' && rule.COUNT) until = toLocalDateKey(REPEAT_STEP[repeat](start.date, Number(rule.COUNT) - 1));

    // "Every Monday and Wednesday" becomes one weekly event for each day.
    for (const weekday of weekdays) {
      const shift = (weekday - start.date.getDay() + 7) % 7;
      const move = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, d.getHours(), d.getMinutes());
      const s = move(start.date);
      const e = end && end >= start.date ? move(end) : null;
      const startKey = toLocalDateKey(s);
      result.events.push({
        id: `${baseId}${replaced ? `~${toLocalDateKey(replaced.date)}` : shift ? `~${DAYS[weekday]}` : ''}`,
        title,
        description: text('DESCRIPTION') || null,
        startAt: start.allDay ? startKey : s.toISOString(),
        endAt: !e ? null : start.allDay ? (toLocalDateKey(e) > startKey ? toLocalDateKey(e) : null) : e.toISOString(),
        allDay: start.allDay ? 1 : 0,
        repeat,
        repeatUntil: until,
        skipDates: repeat !== 'none' && skip.length ? skip.join(',') : null,
        ...(reminders ? { reminders: [...new Set(reminders)].join(',') } : {}),
      });
    }
  }
}
