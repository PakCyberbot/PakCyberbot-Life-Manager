import { useEffect, useMemo } from 'react';
import { useFeedbackStore } from '@life-manager/core';

const COLORS = ['#10c878', '#a78bfa', '#60a5fa', '#fbbf24', '#fb7185', '#2dd4bf'];

/** Confetti for a finished goal. Hidden by CSS when the system asks for less motion. */
export function Celebration() {
  const id = useFeedbackStore((s) => s.celebration);
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: `${Math.random() * 100}%`,
        background: COLORS[i % COLORS.length],
        animationDelay: `${Math.random() * 0.6}s`,
        '--drift': `${Math.random() * 160 - 80}px`,
        '--spin': `${Math.random() * 900 - 450}deg`,
      })),
    // A new set for every celebration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id]
  );
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => useFeedbackStore.setState({ celebration: null }), 3200);
    return () => clearTimeout(timer);
  }, [id]);
  if (!id) return null;
  return (
    <div key={id} aria-hidden className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
      {pieces.map((style, i) => (
        <span key={i} className="confetti" style={style as React.CSSProperties} />
      ))}
    </div>
  );
}
