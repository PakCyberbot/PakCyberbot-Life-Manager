// Turns "dentist tuesday 5pm" into a filled-in form. Plain rules, so it's instant, works offline and
// sends nothing anywhere. The person always sees and confirms the result, so a wrong guess is cheap.

import { toLocalDateKey } from './index';

export type QuickKind = 'task' | 'event' | 'money' | 'link' | 'note' | 'inbox';

export interface QuickParse {
  kind: QuickKind;
  title: string;
  /** Local YYYY-MM-DD. */
  date: string | null;
  /** HH:MM. */
  time: string | null;
  endTime: string | null;
  amount: number | null;
  /** `lent` and `borrowed` are loans: `person` is who with, `date` when it's due back. */
  moneyType: 'add' | 'expense' | 'lent' | 'borrowed';
  person: string | null;
  url: string | null;
  priority: 'low' | 'medium' | 'high';
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAY = DAYS.map((d) => `${d}|${d.slice(0, 3)}${d === 'tuesday' ? '|tues' : d === 'thursday' ? '|thur|thurs' : ''}`).join('|');
const MONTH = MONTHS.map((m) => (m === 'may' ? 'may' : `${m}|${m.slice(0, 3)}${m === 'september' ? '|sept' : ''}`)).join('|');
const CLOCK = String.raw`(\d{1,2})(?::(\d{2}))?\s*(am|pm)|([01]?\d|2[0-3]):([0-5]\d)`;

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const two = (n: number) => String(n).padStart(2, '0');

function clock(groups: (string | undefined)[]): string | null {
  const [h12, m12, half, h24, m24] = groups;
  if (h24 !== undefined) return `${two(Number(h24))}:${m24}`;
  const hour = Number(h12);
  if (hour < 1 || hour > 12 || Number(m12 ?? 0) > 59) return null;
  return `${two((hour % 12) + (half!.toLowerCase() === 'pm' ? 12 : 0))}:${m12 ?? '00'}`;
}

/** A real calendar date, or null ("31 feb"). With no year given, the next time it comes round. */
function dayMonth(day: number, month: number, year: number | null, now: Date): Date | null {
  const make = (y: number) => {
    const d = new Date(y, month, day);
    return d.getMonth() === month && d.getDate() === day ? d : null;
  };
  if (year) return make(year);
  const thisYear = make(now.getFullYear());
  return thisYear && thisYear >= addDays(now, 0) ? thisYear : make(now.getFullYear() + 1) ?? thisYear;
}

export function parseQuick(input: string, now: Date): QuickParse {
  let rest = ` ${input.trim()} `;
  const out: QuickParse = {
    kind: 'task',
    title: '',
    date: null,
    time: null,
    endTime: null,
    amount: null,
    moneyType: 'expense',
    person: null,
    url: null,
    priority: 'medium',
  };
  /** Runs the first match and removes it from the text, unless `use` turns it down. */
  const take = (pattern: string, use: (m: RegExpMatchArray) => boolean | void): boolean => {
    const m = rest.match(new RegExp(String.raw`(?<=[\s,(])(?:${pattern})(?=[\s,.!?)])`, 'i'));
    if (!m || use(m) === false) return false;
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index! + m[0].length)}`;
    return true;
  };

  const url = rest.match(/(?:https?:\/\/|www\.)\S+/i);
  if (url) {
    out.url = url[0].startsWith('www.') ? `https://${url[0]}` : url[0];
    out.kind = 'link';
    out.title = rest.replace(url[0], ' ').replace(/\s+/g, ' ').trim();
    return out;
  }

  if (/^\s*note\s*[:\-]/i.test(rest)) {
    out.kind = 'note';
    out.title = input.trim().replace(/^note\s*[:\-]\s*/i, '');
    return out;
  }

  // "3-5pm", "from 9:00 to 10:30"
  const range =
    take(String.raw`(?:from\s+)?(?:${CLOCK})\s*(?:-|–|to|until)\s*(?:${CLOCK})`, (m) => {
      out.time = clock(m.slice(1, 6));
      out.endTime = clock(m.slice(6, 11));
      return out.time !== null;
    }) ||
    take(String.raw`(?:from\s+)?(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(am|pm)`, (m) => {
      const end = clock([m[2], undefined, m[3], undefined, undefined]);
      const sameHalf = clock([m[1], undefined, m[3], undefined, undefined]);
      if (!end || !sameHalf) return false;
      // "11-1pm" starts in the morning.
      out.time = sameHalf < end ? sameHalf : clock([m[1], undefined, m[3].toLowerCase() === 'pm' ? 'am' : 'pm', undefined, undefined]);
      out.endTime = end;
    });
  if (!range) {
    take(String.raw`(?:at\s+|@\s*)?(?:${CLOCK})`, (m) => (out.time = clock(m.slice(1, 6))) !== null) ||
      take(String.raw`(?:at\s+)?(noon|midnight)`, (m) => void (out.time = m[1].toLowerCase() === 'noon' ? '12:00' : '00:00'));
  }

  const setDate = (d: Date | null) => (d ? ((out.date = toLocalDateKey(d)), true) : false);
  take(String.raw`(?:on\s+|by\s+)?(\d{4})-(\d{2})-(\d{2})`, (m) => setDate(dayMonth(Number(m[3]), Number(m[2]) - 1, Number(m[1]), now))) ||
    take(String.raw`(?:on\s+|by\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH})(?:,?\s+(\d{4}))?`, (m) =>
      setDate(dayMonth(Number(m[1]), MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase().slice(0, 3))), Number(m[3]) || null, now))
    ) ||
    take(String.raw`(?:on\s+|by\s+)?(${MONTH})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?`, (m) =>
      setDate(dayMonth(Number(m[2]), MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3))), Number(m[3]) || null, now))
    ) ||
    take(String.raw`day after tomorrow`, () => setDate(addDays(now, 2))) ||
    take(String.raw`(?:by\s+)?(today|tonight|tomorrow|tmrw)`, (m) => setDate(addDays(now, /^to(day|night)$/i.test(m[1]) ? 0 : 1))) ||
    take(String.raw`in\s+(\d{1,3}|an?)\s+(day|week|month)s?`, (m) => {
      const n = Number(m[1]) || 1;
      return setDate(m[2].toLowerCase() === 'month' ? new Date(now.getFullYear(), now.getMonth() + n, now.getDate()) : addDays(now, m[2].toLowerCase() === 'week' ? n * 7 : n));
    }) ||
    take(String.raw`next\s+week`, () => setDate(addDays(now, 7))) ||
    take(String.raw`(?:on\s+|by\s+)?(next\s+|this\s+)?(${DAY})`, (m) => {
      // A bare "sat" or "sun" is as likely to be a word as a day ("sat with Ali").
      if (!m[1] && /^(sat|sun|wed|mon)$/i.test(m[2]) && !/^(on|by)\s/i.test(m[0]) && !out.time) return false;
      const target = DAYS.findIndex((d) => d.startsWith(m[2].toLowerCase().slice(0, 3)));
      const ahead = (target - now.getDay() + 7) % 7 || 7;
      return setDate(addDays(now, ahead));
    });

  take(String.raw`!{1,3}|urgent|high priority`, () => void (out.priority = 'high')) || take(String.raw`low priority`, () => void (out.priority = 'low'));

  if (!out.time) {
    const amount = String.raw`(?:rs\.?\s*|pkr\s*|usd\s*|[$€£₹]\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(k)?(?:\s*(?:rs|pkr|usd|dollars|rupees))?`;
    const read = (n: string, k?: string) => Number(n.replace(/,/g, '')) * (k ? 1000 : 1);
    // "lent Ali 5000 return friday": the date is already out of the text by now.
    const word = String.raw`(?!(?:i|me|my|for|on|by|until|till|due|return|returns|back|before|money|some)[\s,.])[^\s\d,.$€£₹+-][^\s\d,]*`;
    const name = String.raw`(${word}(?:\s+${word}){0,2})`;
    const loan = (type: 'lent' | 'borrowed', nameFirst: boolean) => (m: RegExpMatchArray) => {
      const [person, n, k] = nameFirst ? [m[1], m[2], m[3]] : [m[3], m[1], m[2]];
      out.amount = read(n, k);
      if (!(out.amount > 0)) return false;
      out.kind = 'money';
      out.moneyType = type;
      out.person = person ?? null;
      return true;
    };
    const isLoan =
      take(String.raw`${name}\s+(?:lent|loaned)\s+me\s+${amount}`, loan('borrowed', true)) ||
      take(String.raw`${name}\s+(?:owes(?:\s+me)?|borrowed)\s+${amount}(?:\s+from\s+me)?`, loan('lent', true)) ||
      take(String.raw`(?:i\s+)?(?:lent|loaned)\s+(?:to\s+)?${name}\s+${amount}`, loan('lent', true)) ||
      take(String.raw`(?:i\s+)?(?:lent|loaned)\s+${amount}(?:\s+to\s+${name})?`, loan('lent', false)) ||
      take(String.raw`(?:i\s+)?(?:borrowed\s+(?:from\s+)?|owe\s+)${name}\s+${amount}`, loan('borrowed', true)) ||
      take(String.raw`(?:i\s+)?(?:borrowed|owe)\s+${amount}(?:\s+(?:from|to)\s+${name})?`, loan('borrowed', false));
    if (isLoan) {
      rest = rest.replace(/(?<=\s)(?:(?:will|to|should)\s+)?(?:be\s+)?(?:return(?:s|ed|ing)?|(?:give|pay|gives|pays)\s+(?:it\s+)?back|due(?:\s+back)?|back|until|till|before)(?:\s+(?:it|on|by))?(?=\s)/gi, ' ');
      rest = rest.replace(/^\s*for\s/i, ' ');
    }
    const money = (type: 'add' | 'expense') => (m: RegExpMatchArray) => {
      out.amount = read(m[1], m[2]);
      out.moneyType = type;
      out.kind = 'money';
      return out.amount > 0;
    };
    isLoan ||
      take(String.raw`(?:spent|paid)\s+${amount}(?:\s+(?:on|for))?`, money('expense')) ||
      take(String.raw`(?:earned|received|saved|got\s+paid)\s+${amount}(?:\s+(?:from|for))?`, money('add')) ||
      take(String.raw`\+\s*${amount}`, money('add')) ||
      take(String.raw`-\s*${amount}`, money('expense')) ||
      // "500 groceries": a number first. Small ones are more likely a count ("2 eggs", "10 pushups").
      (/^\s*(?:rs|pkr|usd|[$€£₹])/i.test(rest) && take(amount, money('expense'))) ||
      (/^\s*(?:\d{3,}|\d{1,3}(?:,\d{3})+|\d+k)\s+[a-z]/i.test(rest) && take(amount, money('expense')));
  }

  out.title = rest
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .trim()
    .replace(/^[,.\-–:]+\s*|\s*[,\-–:]+$/g, '')
    .trim();
  if (out.kind === 'task' && out.time) {
    out.kind = 'event';
    // A time that's already gone today means tomorrow.
    if (!out.date) out.date = toLocalDateKey(out.time > `${two(now.getHours())}:${two(now.getMinutes())}` ? now : addDays(now, 1));
  }
  return out;
}
