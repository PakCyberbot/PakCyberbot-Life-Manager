import { describe, expect, it } from 'vitest';
import { PAST_FLOOR_OPACITY, computePositions, dimOpacityAt, effectiveHourAt, isPmForLabel, toDecimalHours } from './LiveRotatingClock';

// Formalizes the standalone verification scripts CLAUDE.md documents for this file's own math
// ("verified against the spec's own worked examples... via a standalone Node script before wiring
// the formula in") — same reasoning as ClockView.test.ts.

describe('isPmForLabel', () => {
  it('reads AM at the exact AM instant itself, flips to PM just after (7 o\'clock worked example)', () => {
    expect(isPmForLabel(7, 7)).toBe(false); // 7:00:00 AM exactly — still AM
    expect(isPmForLabel(7, 7.0001)).toBe(true); // an instant later — flips to PM
  });

  it('reads PM at the exact PM instant itself, flips back to AM just after', () => {
    expect(isPmForLabel(7, 19)).toBe(true); // 7:00:00 PM exactly — still PM
    expect(isPmForLabel(7, 19.0001)).toBe(false); // an instant later — flips back to AM
  });

  it('handles the position-12 midnight/noon wraparound (its AM instant is hour 0, not hour 12)', () => {
    expect(isPmForLabel(12, 0)).toBe(false); // midnight exactly — still AM
    expect(isPmForLabel(12, 0.0001)).toBe(true); // just after midnight — next "12" is noon, flips to PM
    expect(isPmForLabel(12, 12)).toBe(true); // noon exactly — still PM
    expect(isPmForLabel(12, 12.0001)).toBe(false); // just after noon — flips back to AM
  });
});

describe('effectiveHourAt', () => {
  it('returns the real 24h hour a dial position is currently showing', () => {
    expect(effectiveHourAt(7, 7)).toBe(7); // still AM
    expect(effectiveHourAt(7, 7.5)).toBe(19); // flipped to PM (19:00 = 7pm)
  });

  it('position 12 flips between hour 0 and hour 12, never 12 and 24 — the real bug this guards against', () => {
    // CLAUDE.md: "a first attempt at this used `p` itself in the AM/PM comparison for every
    // position, which is wrong for the p=12 case specifically (its AM occurrence is hour 0, not
    // hour 12) — caught by a standalone script sweeping decimalHours across a full day at p=12
    // and finding it never flipped to PM at all around midday."
    expect(effectiveHourAt(12, 0)).toBe(0);
    expect(effectiveHourAt(12, 0.0001)).toBe(12);
    expect(effectiveHourAt(12, 11.9999)).toBe(12);
    expect(effectiveHourAt(12, 12.0001)).toBe(0);
  });
});

describe('dimOpacityAt', () => {
  const decimalHours = 19; // the hand sits at dial position 7 (19 % 12 === 7)

  it('is brightest (1) exactly at the hand\'s own position', () => {
    expect(dimOpacityAt(7, decimalHours)).toBe(1);
  });

  it('dims smoothly hour by hour through every upcoming (forward/clockwise) position', () => {
    const next = dimOpacityAt(8, decimalHours);
    const further = dimOpacityAt(9, decimalHours);
    expect(next).toBeLessThan(1);
    expect(further).toBeLessThan(next);
  });

  it('bottoms out at the position immediately behind the hand — never flat "ahead=full, behind=dim"', () => {
    // Position 6 is one hour *behind* the hand (which sits at 7) — the farthest point away in the
    // forward-sweep direction, so it's the dimmest of all 12 positions.
    const immediatelyBehind = dimOpacityAt(6, decimalHours);
    const allOthers = [1, 2, 3, 4, 5, 8, 9, 10, 11, 12].map((p: number) => dimOpacityAt(p, decimalHours));
    expect(Math.min(...allOthers)).toBeGreaterThan(immediatelyBehind);
  });

  it('never dims below the documented floor opacity', () => {
    for (let p = 1; p <= 12; p++) {
      expect(dimOpacityAt(p, decimalHours)).toBeGreaterThanOrEqual(PAST_FLOOR_OPACITY);
    }
  });

  it('approaches (but needs a continuous sweep to actually reach) the floor just behind the hand', () => {
    // A position almost exactly 12h behind the hand (continuous, not a discrete hour-label) gets
    // arbitrarily close to the floor — this is what the ring's 240-sample sweep relies on.
    expect(dimOpacityAt(6.99, decimalHours)).toBeCloseTo(PAST_FLOOR_OPACITY, 2);
  });
});

describe('computePositions', () => {
  it('returns all 12 dial positions with the standard clock-face angles', () => {
    const positions = computePositions(12); // noon
    expect(positions).toHaveLength(12);
    expect(positions.map((p) => p.label)).toEqual([12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(positions.map((p) => p.angle)).toEqual([0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]);
  });

  it('the hand\'s own position is always the brightest (dim === 1)', () => {
    const positions = computePositions(19); // hand at position 7
    const atHand = positions.find((p) => p.label === 7)!;
    expect(atHand.dim).toBe(1);
  });
});

describe('toDecimalHours', () => {
  it('matches ClockView.tsx\'s own copy of this conversion', () => {
    expect(toDecimalHours('09:30')).toBe(9.5);
  });
});
