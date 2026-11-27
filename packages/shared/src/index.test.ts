import { describe, expect, it } from 'vitest';
import {
  ageAtOccurrence,
  formatCurrency,
  formatDate,
  formatMinutes,
  isCliProviderId,
  isPastEvent,
  isSameMonth,
  minutesBetween,
  nextBirthdayOccurrence,
  parseMindMapData,
  relativeDayLabel,
  resolveBookLocalPath,
  startOfMonth,
  toLocalDateKey,
  type BookLocalFile,
  type CalendarEvent,
} from './index';

function makeEvent(startAt: string, endAt: string | null = null): CalendarEvent {
  return {
    id: 'e1',
    title: 'Test event',
    startAt,
    endAt,
    allDay: 0,
    color: 'blue',
    createdAt: startAt,
    updatedAt: startAt,
    deletedAt: null,
  };
}

describe('toLocalDateKey', () => {
  // The real bug this guards against (see CLAUDE.md's Calendar section): toISOString().slice(0,10)
  // converts to UTC first and silently shifts the date for any positive-UTC-offset timezone. This
  // function must only ever use the Date's own local getters.
  it('reads the local calendar day, not the UTC one', () => {
    // 11pm local time on Jan 1st is still Jan 2nd UTC in any positive-offset timezone — a
    // UTC-based implementation would wrongly report "2024-01-02" here.
    const d = new Date(2024, 0, 1, 23, 0, 0);
    expect(toLocalDateKey(d)).toBe('2024-01-01');
  });

  it('pads single-digit months and days', () => {
    expect(toLocalDateKey(new Date(2024, 0, 5))).toBe('2024-01-05');
  });
});

describe('minutesBetween', () => {
  it('computes a same-day range normally', () => {
    expect(minutesBetween('09:00', '17:30')).toBe(8 * 60 + 30);
  });

  it('wraps past midnight when end is numerically earlier than start', () => {
    // Sleeping at 23:00, waking at 07:00 — the overnight-wrap case this function exists for.
    expect(minutesBetween('23:00', '07:00')).toBe(8 * 60);
  });

  it('treats an identical start/end as a full 24h wrap, not zero', () => {
    expect(minutesBetween('09:00', '09:00')).toBe(24 * 60);
  });
});

describe('formatMinutes', () => {
  it('formats whole hours with no minutes suffix', () => {
    expect(formatMinutes(120)).toBe('2h');
  });

  it('formats hours and minutes together', () => {
    expect(formatMinutes(125)).toBe('2h 5m');
  });
});

describe('isPastEvent', () => {
  const now = new Date('2026-06-15T12:00:00');

  it('is false for an event ending in the future', () => {
    expect(isPastEvent(makeEvent('2026-06-15T13:00:00', '2026-06-15T14:00:00'), now)).toBe(false);
  });

  it('is true for an event that already ended', () => {
    expect(isPastEvent(makeEvent('2026-06-14T10:00:00', '2026-06-14T11:00:00'), now)).toBe(true);
  });

  it('falls back to startAt when endAt is null', () => {
    expect(isPastEvent(makeEvent('2026-06-14T10:00:00', null), now)).toBe(true);
    expect(isPastEvent(makeEvent('2026-06-16T10:00:00', null), now)).toBe(false);
  });
});

describe('relativeDayLabel', () => {
  const now = new Date(2026, 5, 15); // June 15, 2026 — a Monday

  it('labels today, tomorrow, and yesterday', () => {
    expect(relativeDayLabel(new Date(2026, 5, 15).toISOString(), now)).toBe('Today');
    expect(relativeDayLabel(new Date(2026, 5, 16).toISOString(), now)).toBe('Tomorrow');
    expect(relativeDayLabel(new Date(2026, 5, 14).toISOString(), now)).toBe('Yesterday');
  });

  it('labels a day later this week by weekday name', () => {
    const label = relativeDayLabel(new Date(2026, 5, 18).toISOString(), now); // Thursday
    expect(label).toBe('Thursday');
  });

  it('falls back to a plain formatted date beyond a week out', () => {
    const label = relativeDayLabel(new Date(2026, 6, 1).toISOString(), now);
    expect(label).toBe(formatDate(new Date(2026, 6, 1).toISOString()));
  });
});

describe('nextBirthdayOccurrence', () => {
  it('returns this year\'s date when it has not happened yet', () => {
    const from = new Date(2026, 0, 1); // Jan 1
    const next = nextBirthdayOccurrence({ month: 6, day: 15 }, from);
    expect(next.getFullYear()).toBe(2026);
    expect(next.getMonth()).toBe(5);
    expect(next.getDate()).toBe(15);
  });

  it('rolls into next year once this year\'s date has already passed', () => {
    const from = new Date(2026, 6, 1); // July 1 — after June 15
    const next = nextBirthdayOccurrence({ month: 6, day: 15 }, from);
    expect(next.getFullYear()).toBe(2027);
  });

  it('treats the birthday occurring today as "next" (not already passed)', () => {
    const from = new Date(2026, 5, 15);
    const next = nextBirthdayOccurrence({ month: 6, day: 15 }, from);
    expect(next.getFullYear()).toBe(2026);
  });
});

describe('ageAtOccurrence', () => {
  it('computes age from a birth year', () => {
    expect(ageAtOccurrence({ year: 1990 }, new Date(2026, 5, 15))).toBe(36);
  });

  it('is null with no birth year given', () => {
    expect(ageAtOccurrence({ year: undefined }, new Date(2026, 5, 15))).toBeNull();
    expect(ageAtOccurrence({ year: null }, new Date(2026, 5, 15))).toBeNull();
  });
});

describe('isSameMonth / startOfMonth', () => {
  it('matches year and month, ignoring day', () => {
    expect(isSameMonth(new Date(2026, 5, 1).toISOString(), new Date(2026, 5, 28))).toBe(true);
    expect(isSameMonth(new Date(2026, 4, 30).toISOString(), new Date(2026, 5, 1))).toBe(false);
  });

  it('startOfMonth always lands on day 1', () => {
    const start = startOfMonth(new Date(2026, 5, 28));
    expect(start.getDate()).toBe(1);
    expect(start.getMonth()).toBe(5);
  });
});

describe('formatCurrency / formatDate', () => {
  it('formats a currency amount', () => {
    expect(formatCurrency(1234.5, 'USD')).toContain('1,234.5');
  });

  it('returns an empty string for a null/undefined/invalid date', () => {
    expect(formatDate(null)).toBe('');
    expect(formatDate(undefined)).toBe('');
    expect(formatDate('not a date')).toBe('');
  });
});

describe('isCliProviderId', () => {
  it('is true for every CLI provider id', () => {
    expect(isCliProviderId('claude-cli')).toBe(true);
    expect(isCliProviderId('codex-cli')).toBe(true);
    expect(isCliProviderId('opencode-cli')).toBe(true);
  });

  it('is false for an API-key provider id', () => {
    expect(isCliProviderId('gemini')).toBe(false);
    expect(isCliProviderId('openai')).toBe(false);
    expect(isCliProviderId('anthropic')).toBe(false);
  });
});

describe('resolveBookLocalPath', () => {
  const book = { id: 'b1', filePath: '/legacy/path.pdf', hostname: 'desktop-pc' };

  it('returns null with no hostname to compare against', () => {
    expect(resolveBookLocalPath(book, null, [])).toBeNull();
  });

  it('prefers a per-device bookLocalFiles entry over the legacy filePath/hostname pair', () => {
    const localFiles: BookLocalFile[] = [
      {
        id: 'lf1',
        bookId: 'b1',
        hostname: 'phone-1',
        filePath: '/phone/path.pdf',
        createdAt: '',
        updatedAt: '',
        deletedAt: null,
      },
    ];
    expect(resolveBookLocalPath(book, 'phone-1', localFiles)).toBe('/phone/path.pdf');
  });

  it('falls back to the legacy filePath/hostname pair when this device added it originally', () => {
    expect(resolveBookLocalPath(book, 'desktop-pc', [])).toBe('/legacy/path.pdf');
  });

  it('returns null when neither a per-device entry nor the legacy pair matches this hostname', () => {
    expect(resolveBookLocalPath(book, 'some-other-pc', [])).toBeNull();
  });
});

describe('parseMindMapData', () => {
  it('returns an empty canvas for null/undefined/empty input', () => {
    expect(parseMindMapData(null)).toEqual({ version: 1, nodes: [], edges: [], strokes: [], viewport: { x: 0, y: 0, zoom: 1 } });
    expect(parseMindMapData(undefined).nodes).toEqual([]);
    expect(parseMindMapData('').nodes).toEqual([]);
  });

  it('returns an empty canvas for malformed JSON rather than throwing', () => {
    expect(() => parseMindMapData('{not json')).not.toThrow();
    expect(parseMindMapData('{not json').nodes).toEqual([]);
  });

  it('fills in missing arrays on a partially-written document', () => {
    const parsed = parseMindMapData(JSON.stringify({ nodes: [{ id: 'n1' }] }));
    expect(parsed.nodes).toHaveLength(1);
    expect(parsed.edges).toEqual([]);
    expect(parsed.strokes).toEqual([]);
  });

  it('migrates a legacy single `arrow: true` edge to arrowEnd', () => {
    const parsed = parseMindMapData(
      JSON.stringify({ nodes: [], edges: [{ id: 'e1', from: 'a', to: 'b', arrow: true }], strokes: [] })
    );
    expect((parsed.edges[0] as { arrowEnd?: boolean }).arrowEnd).toBe(true);
  });

  it('leaves an edge with explicit arrowStart/arrowEnd untouched', () => {
    const parsed = parseMindMapData(
      JSON.stringify({ nodes: [], edges: [{ id: 'e1', from: 'a', to: 'b', arrowStart: true, arrowEnd: false }], strokes: [] })
    );
    expect((parsed.edges[0] as { arrowStart?: boolean; arrowEnd?: boolean }).arrowStart).toBe(true);
    expect((parsed.edges[0] as { arrowStart?: boolean; arrowEnd?: boolean }).arrowEnd).toBe(false);
  });

  it('falls back to a default viewport when zoom is missing or invalid', () => {
    expect(parseMindMapData(JSON.stringify({ viewport: { x: 5, y: 5 } })).viewport).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(parseMindMapData(JSON.stringify({ viewport: { x: 5, y: 5, zoom: 0 } })).viewport).toEqual({ x: 0, y: 0, zoom: 1 });
  });
});
