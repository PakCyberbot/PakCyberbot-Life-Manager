import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { DAY_MINUTES, fromMinutesOfDay, placeSideBySide } from '@life-manager/shared';
import { eventColor } from './eventColors';

const HOUR_HEIGHT = 48;
const SNAP = 15;
const MIN_LENGTH = 15;
const DRAG_THRESHOLD = 4;

export interface GridColumn {
  key: string;
  label: string;
  sublabel?: string;
  isToday?: boolean;
  onHeaderClick?: () => void;
}

export interface GridItem {
  id: string;
  /** Minutes from midnight of the first column; may begin before it or run past the last one. */
  start: number;
  length: number;
  title: string;
  color: string;
  /** Can be dragged and resized. Others only open. */
  movable: boolean;
  faded?: boolean;
  /** Said in the tooltip and shown with an amber edge. */
  warning?: string;
}

interface Drag {
  id: string;
  mode: 'move' | 'resize';
  start: number;
  length: number;
}

const snap = (min: number) => Math.round(min / SNAP) * SNAP;

/** Days side by side with their hours: drag a block to move it, drag its lower edge to change how
 * long it is, click an empty hour to add something there. Used for events and for time slots. */
export function TimeGrid({
  columns,
  items,
  now,
  topRow,
  onOpen,
  onChange,
  onCreate,
  formatTime = fromMinutesOfDay,
}: {
  columns: GridColumn[];
  items: GridItem[];
  /** Minutes from midnight of the first column. */
  now?: number;
  /** One cell per column above the hours, for things that last all day. */
  topRow?: ReactNode[];
  onOpen: (id: string) => void;
  onChange: (id: string, start: number, length: number, mode: 'move' | 'resize') => void;
  onCreate: (start: number) => void;
  formatTime?: (minutesOfDay: number) => string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Clears the drag that's under way, e.g. when Escape is pressed. */
  const cancelDrag = useRef<(() => void) | null>(null);

  useEffect(() => {
    const first = Math.min(...items.filter((i) => i.start >= 0).map((i) => i.start % DAY_MINUTES), 8 * 60);
    scroller.current?.scrollTo({ top: Math.max(0, first / 60 - 0.5) * HOUR_HEIGHT });
    // Only when it opens: jumping while you work in it would be annoying.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => cancelDrag.current?.(), []);

  const shown = useMemo(() => items.map((i) => (drag?.id === i.id ? { ...i, start: drag.start, length: drag.length } : i)), [items, drag]);

  /** Each column's pieces: something that runs past midnight has one in each day. */
  const byColumn = useMemo(
    () =>
      columns.map((_c, day) => {
        const dayStart = day * DAY_MINUTES;
        const pieces = shown
          .filter((i) => i.start < dayStart + DAY_MINUTES && i.start + i.length > dayStart)
          .map((item) => ({
            id: item.id,
            item,
            start: Math.max(0, item.start - dayStart),
            end: Math.min(DAY_MINUTES, item.start + item.length - dayStart),
            isFirst: item.start >= dayStart,
            isLast: item.start + item.length <= dayStart + DAY_MINUTES,
          }));
        // A very short block is drawn taller than it is, so its neighbour has to make room.
        const places = placeSideBySide(pieces.map((p) => ({ ...p, end: Math.max(p.end, p.start + 20) })));
        return pieces.map((p) => ({ ...p, place: places.get(p.id)! }));
      }),
    [columns, shown]
  );

  const beginDrag = (e: React.PointerEvent, item: GridItem, mode: Drag['mode']) => {
    if (e.button !== 0 || !body.current) return;
    e.stopPropagation();
    // The grid, not the block: a block dragged to another day is redrawn there as a new element.
    const target = body.current;
    const columnWidth = body.current.getBoundingClientRect().width / columns.length;
    const from = { x: e.clientX, y: e.clientY, scroll: scroller.current!.scrollTop };
    let latest: Drag | null = null;

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y + scroller.current!.scrollTop - from.scroll;
      if (!item.movable || (!latest && Math.hypot(dx, dy) < DRAG_THRESHOLD)) return;
      if (!latest) target.setPointerCapture(ev.pointerId);
      const minutes = (dy / HOUR_HEIGHT) * 60;
      if (mode === 'resize') {
        latest = { id: item.id, mode, start: item.start, length: Math.max(MIN_LENGTH, snap(item.start + item.length + minutes) - item.start) };
      } else {
        const oldDay = Math.floor(item.start / DAY_MINUTES);
        const day = Math.min(columns.length - 1, Math.max(0, oldDay + Math.round(dx / columnWidth)));
        const minuteOfDay = Math.min(DAY_MINUTES - SNAP, Math.max(0, snap(item.start - oldDay * DAY_MINUTES + minutes)));
        latest = { id: item.id, mode, start: day * DAY_MINUTES + minuteOfDay, length: item.length };
      }
      setDrag(latest);
    };
    const stop = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', onKey, true);
      cancelDrag.current = null;
      setDrag(null);
    };
    const up = () => {
      const result = latest;
      stop();
      if (!result) onOpen(item.id);
      else if (result.start !== item.start || result.length !== item.length) onChange(item.id, result.start, result.length, mode);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      stop();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', onKey, true);
    cancelDrag.current = stop;
  };

  const timeRange = (i: { start: number; length: number }) => {
    const at = (m: number) => formatTime(((m % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES);
    return `${at(i.start)} – ${at(i.start + i.length)}`;
  };
  const gridColumns = { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` };

  return (
    <div>
      <div className="flex border-b border-border pr-[10px]">
        <div className="w-14 shrink-0" />
        <div className="grid flex-1" style={gridColumns}>
          {columns.map((c) => (
            <button
              key={c.key}
              onClick={c.onHeaderClick}
              disabled={!c.onHeaderClick}
              className={clsx('py-2 text-center text-xs font-medium', c.isToday ? 'text-primary' : 'text-muted', c.onHeaderClick && 'hover:text-foreground')}
            >
              {c.label}
              {c.sublabel && <span className={clsx('ml-1.5 text-sm font-semibold', !c.isToday && 'text-foreground')}>{c.sublabel}</span>}
            </button>
          ))}
        </div>
      </div>
      {topRow && (
        <div className="flex max-h-40 overflow-y-scroll border-b border-border">
          <div className="w-14 shrink-0" />
          <div className="grid flex-1" style={gridColumns}>
            {topRow.map((cell, i) => (
              <div key={columns[i].key} className="min-h-[1.75rem] min-w-0 border-l border-border">
                {cell}
              </div>
            ))}
          </div>
        </div>
      )}
      <div ref={scroller} className="flex max-h-[62vh] min-h-[320px] overflow-y-scroll">
        <div className="relative w-14 shrink-0" style={{ height: 24 * HOUR_HEIGHT }}>
          {Array.from({ length: 23 }, (_x, h) => (
            <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-muted" style={{ top: (h + 1) * HOUR_HEIGHT }}>
              {formatTime((h + 1) * 60)}
            </span>
          ))}
        </div>
        <div ref={body} className="relative grid flex-1 select-none" style={{ ...gridColumns, height: 24 * HOUR_HEIGHT }}>
          {columns.map((c, day) => (
            <div
              key={c.key}
              data-day={day}
              onClick={(e) => {
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                onCreate(day * DAY_MINUTES + Math.floor(((y / HOUR_HEIGHT) * 60) / 30) * 30);
              }}
              className={clsx('relative border-l border-border', c.isToday && 'bg-primary/[0.04]')}
              style={{ backgroundImage: 'linear-gradient(to bottom, rgb(var(--color-border)) 1px, transparent 1px)', backgroundSize: `100% ${HOUR_HEIGHT}px` }}
            >
              {byColumn[day].map(({ item, start, end, isFirst, isLast, place }) => {
                const color = eventColor(item.color);
                const height = Math.max(18, ((end - start) / 60) * HOUR_HEIGHT - 2);
                return (
                  <div
                    key={item.id}
                    data-item={item.id}
                    role="button"
                    tabIndex={0}
                    title={[item.title, timeRange(item), item.warning].filter(Boolean).join('\n')}
                    onPointerDown={(e) => beginDrag(e, item, 'move')}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpen(item.id);
                      }
                    }}
                    className={clsx(
                      'absolute overflow-hidden bg-surface text-left shadow-sm outline-none ring-primary focus-visible:ring-2',
                      isFirst && 'rounded-t-md',
                      isLast && 'rounded-b-md',
                      item.warning && 'ring-1 ring-amber-500',
                      item.faded && 'opacity-60',
                      item.movable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                      drag?.id === item.id && 'z-20 shadow-lg'
                    )}
                    style={{
                      top: (start / 60) * HOUR_HEIGHT + 1,
                      height,
                      left: `calc(${(place.column / place.columns) * 100}% + 2px)`,
                      width: `calc(${100 / place.columns}% - 5px)`,
                    }}
                  >
                    <div className={clsx('h-full border-l-[3px] px-1.5 py-0.5 text-xs leading-tight', color.tintClassName, color.borderClassName)}>
                      <p className="truncate font-medium">{item.title}</p>
                      {(height > 32 || drag?.id === item.id) && <p className="truncate text-[11px] text-muted">{timeRange(item)}</p>}
                    </div>
                    {item.movable && isLast && (
                      <div data-resize onPointerDown={(e) => beginDrag(e, item, 'resize')} className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {now !== undefined && now >= 0 && now < columns.length * DAY_MINUTES && (
            <div
              className="pointer-events-none absolute z-10 h-0.5 bg-red-500"
              style={{ top: ((now % DAY_MINUTES) / 60) * HOUR_HEIGHT, left: `${(Math.floor(now / DAY_MINUTES) / columns.length) * 100}%`, width: `${100 / columns.length}%` }}
            >
              <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-red-500" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
