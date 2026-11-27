import { describe, expect, it } from 'vitest';
import { describeArc, splitIntoClockSegments, toDecimalHours } from './ClockView';

// Formalizes the standalone Node-script verification CLAUDE.md documents for this exact file
// ("verified against 6 cases ... via a standalone Node script reimplementing the same formulas
// before wiring them into the component") as real, re-runnable tests — the point being that the
// *next* change to this geometry gets checked automatically instead of needing another one-off
// script someone has to remember to write.

describe('toDecimalHours', () => {
  it('converts HH:MM to a decimal hour', () => {
    expect(toDecimalHours('09:30')).toBe(9.5);
    expect(toDecimalHours('00:00')).toBe(0);
    expect(toDecimalHours('23:45')).toBe(23.75);
  });
});

describe('splitIntoClockSegments', () => {
  it('a plain AM slot stays entirely on the AM face', () => {
    const segs = splitIntoClockSegments(9, 11);
    expect(segs).toEqual([{ clock: 'am', startAngle: 270, endAngle: 330 }]);
  });

  it('a plain PM slot stays entirely on the PM face, angles re-based to that face\'s own 0-360', () => {
    const segs = splitIntoClockSegments(14, 16); // 2pm-4pm
    expect(segs).toEqual([{ clock: 'pm', startAngle: 60, endAngle: 120 }]);
  });

  it('a slot spanning the AM/PM boundary (e.g. 11am-1pm) splits into one segment per face', () => {
    const segs = splitIntoClockSegments(11, 13);
    expect(segs).toEqual([
      { clock: 'am', startAngle: 330, endAngle: 360 },
      { clock: 'pm', startAngle: 0, endAngle: 30 },
    ]);
  });

  it('an overnight-wrapped slot (e.g. sleep 23:00-07:00, passed as [23, 31)) splits PM then AM', () => {
    const segs = splitIntoClockSegments(23, 31);
    expect(segs).toEqual([
      { clock: 'pm', startAngle: 330, endAngle: 360 },
      { clock: 'am', startAngle: 0, endAngle: 210 }, // the [24,36) window maps back onto the AM face
    ]);
  });

  it('a full 24h AM-face day ([0,12)) produces one full-width AM segment', () => {
    expect(splitIntoClockSegments(0, 12)).toEqual([{ clock: 'am', startAngle: 0, endAngle: 360 }]);
  });

  it('a full 24h PM-face day ([12,24)) produces one full-width PM segment', () => {
    expect(splitIntoClockSegments(12, 24)).toEqual([{ clock: 'pm', startAngle: 0, endAngle: 360 }]);
  });

  it('a zero-length range produces no segments', () => {
    expect(splitIntoClockSegments(9, 9)).toEqual([]);
  });
});

describe('describeArc', () => {
  it('produces an SVG arc path for a normal (< 180°) sweep', () => {
    const d = describeArc(50, 0, 90);
    expect(d).toMatch(/^M .* A 50 50 0 0 1 .*$/);
  });

  it('sets the large-arc-flag for a sweep over 180°', () => {
    const d = describeArc(50, 0, 270);
    expect(d).toMatch(/^M .* A 50 50 0 1 1 .*$/);
  });

  it('returns an empty string for a zero/negative sweep (end <= start)', () => {
    expect(describeArc(50, 90, 90)).toBe('');
    expect(describeArc(50, 90, 10)).toBe('');
  });

  it('splits a would-be full 360° sweep into two 180° arcs instead of degenerating to a point', () => {
    const d = describeArc(50, 0, 360);
    // Two "A 50 50 0 ..." commands, not one (and not the single-point degenerate case a literal
    // 0°->360° path would produce in SVG).
    expect(d.match(/A 50 50/g)).toHaveLength(2);
  });
});
