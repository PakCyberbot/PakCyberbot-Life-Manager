import { type PointerEvent, type ReactNode, useRef, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { buzz } from '../../lib/buzz';

const START = 12;
const ENOUGH = 90;

/** A row to finish by swiping right and delete by swiping left. Touch only: with a mouse it's an
 * ordinary row, and the row's own buttons always do the same things. */
export function SwipeRow({ onDone, onDelete, children }: { onDone?: () => void; onDelete?: () => void; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const press = useRef<{ x: number; y: number; id: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const x = e.clientX - p.x;
    if (!p.swiping) {
      if (Math.abs(x) < START || Math.abs(x) < 1.5 * Math.abs(e.clientY - p.y)) return;
      p.swiping = swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const next = x > 0 ? (onDone ? x : 0) : onDelete ? x : 0;
    if (Math.abs(next) >= ENOUGH !== Math.abs(dx) >= ENOUGH) buzz();
    setDx(next);
  };
  const end = (act: boolean) => {
    if (act && press.current?.swiping && Math.abs(dx) >= ENOUGH) (dx > 0 ? onDone : onDelete)?.();
    press.current = null;
    setDx(0);
  };

  const enough = Math.abs(dx) >= ENOUGH;
  return (
    <div className="relative overflow-hidden rounded-lg">
      {dx !== 0 && (
        <div
          aria-hidden
          className={clsx('absolute inset-0 flex items-center px-5', dx > 0 ? 'justify-start' : 'justify-end', enough ? (dx > 0 ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white') : 'bg-border/60 text-muted')}
        >
          {dx > 0 ? <Check size={18} /> : <Trash2 size={18} />}
        </div>
      )}
      <div
        className={clsx('relative touch-pan-y', dx === 0 ? 'transition-transform' : 'bg-surface')}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onPointerDown={(e) => {
          swiped.current = false;
          if (e.pointerType === 'touch') press.current = { x: e.clientX, y: e.clientY, id: e.pointerId, swiping: false };
        }}
        onPointerMove={move}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        // Letting go after a swipe isn't a tap on what's underneath.
        onClickCapture={(e) => {
          if (!swiped.current) return;
          swiped.current = false;
          e.stopPropagation();
          e.preventDefault();
        }}
      >
        {children}
      </div>
    </div>
  );
}
