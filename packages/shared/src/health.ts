// Weight maths that never mixes units.

const LB_PER_KG = 2.2046226218;

export const toKg = (weight: number, unit: string): number => (unit === 'lb' ? weight / LB_PER_KG : weight);
export const fromKg = (kg: number, unit: string): number => (unit === 'lb' ? kg * LB_PER_KG : kg);

export interface WeightChange {
  /** In the newer entry's own unit. */
  delta: number;
  /** Whether it moved toward the target; null when there's no target to judge it by. */
  towardTarget: boolean | null;
}

/** null when the change is too small to show. */
export function weightChange(
  current: { weight: number; unit: string },
  previous: { weight: number; unit: string },
  targetKg: number | null
): WeightChange | null {
  const [now, before] = [toKg(current.weight, current.unit), toKg(previous.weight, previous.unit)];
  const delta = fromKg(now - before, current.unit);
  if (Math.abs(delta) < 0.05) return null;
  return { delta, towardTarget: targetKg ? Math.abs(now - targetKg) < Math.abs(before - targetKg) : null };
}
