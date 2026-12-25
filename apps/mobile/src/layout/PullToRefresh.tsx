import { type RefObject, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import clsx from 'clsx';
import { buzz } from '@life-manager/ui';

const ENOUGH = 70;
const MOST = 110;

/** Whether the finger is on the page itself, at its very top: not in a dialog or reader, nor in a
 * list that has its own scrolling left to do. */
function canPull(target: Element, page: HTMLElement): boolean {
  if (page.scrollTop > 0 || target.closest('[role="dialog"], .fixed, input[type="range"]')) return false;
  for (let el: Element | null = target; el && el !== page; el = el.parentElement) if (el.scrollTop > 0) return false;
  return true;
}

export function PullToRefresh({ page, onRefresh }: { page: RefObject<HTMLElement>; onRefresh: () => Promise<void> }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    const el = page.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let distance = 0;
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && canPull(e.target as Element, el) ? { x: t.clientX, y: t.clientY } : null;
      distance = 0;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const dy = e.touches[0].clientY - start.y;
      if (distance === 0 && (dy < 8 || Math.abs(e.touches[0].clientX - start.x) > dy)) {
        // The first real movement decides: up or sideways is somebody scrolling or swiping.
        if (Math.abs(dy) > 8 || Math.abs(e.touches[0].clientX - start.x) > 8) start = null;
        return;
      }
      e.preventDefault();
      const next = Math.max(0.1, Math.min(MOST, dy / 2));
      if (next >= ENOUGH !== distance >= ENOUGH) buzz();
      setPull((distance = next));
    };
    const up = () => {
      const go = start && distance >= ENOUGH;
      start = null;
      setPull(0);
      if (!go) return;
      setBusy(true);
      void refresh.current().finally(() => setBusy(false));
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [page]);

  if (!busy && pull < 5) return null;
  return (
    <div role="status" aria-label={busy ? 'Refreshing' : undefined} className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-20 flex justify-center" style={{ transform: `translateY(${busy ? 24 : pull - 30}px)` }}>
      <span className={clsx('rounded-full border border-border bg-surface p-2.5 shadow-lg', busy || pull >= ENOUGH ? 'text-primary' : 'text-muted')}>
        <RefreshCw size={18} className={busy ? 'animate-spin' : undefined} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)` }} />
      </span>
    </div>
  );
}
