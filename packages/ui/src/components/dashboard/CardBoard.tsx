import { type ReactNode, useState } from 'react';
import { ArrowDown, ArrowUp, EyeOff, GripVertical, Maximize2, Minimize2, Plus, RotateCcw } from 'lucide-react';
import clsx from 'clsx';
import { arrangeCards, DEFAULT_PREFS, useSettingsStore } from '@life-manager/core';
import { Button } from '../ui/Button';

export interface BoardCard {
  id: string;
  title: string;
  /** Takes the full width unless the user says otherwise. */
  wide?: boolean;
  /** Rough height next to an ordinary card (1), used to balance the two columns. */
  tall?: number;
  /** null when there's nothing to show; the card then only appears while customizing. */
  content: ReactNode | null;
}

/** Dashboard cards the user can reorder, hide and (with `columns`) resize. */
export function CardBoard({
  cards,
  prefKey,
  columns = false,
  editing,
  onDone,
}: {
  cards: BoardCard[];
  prefKey: 'dashboard' | 'dashboardMobile';
  columns?: boolean;
  editing: boolean;
  onDone: () => void;
}) {
  const layout = useSettingsStore((s) => s.prefs[prefKey]);
  const setPref = useSettingsStore((s) => s.setPref);
  const [dragging, setDragging] = useState<string | null>(null);
  const { shown, hidden } = arrangeCards(cards, layout);
  const visible = editing ? shown : shown.filter((c) => c.content !== null);
  const isWide = (c: BoardCard) => layout.wide[c.id] ?? !!c.wide;

  const move = (id: string, to: number) => {
    const ids = shown.map((c) => c.id).filter((x) => x !== id);
    ids.splice(Math.max(0, Math.min(to, ids.length)), 0, id);
    void setPref(prefKey, { ...layout, order: [...ids, ...hidden.map((c) => c.id)] });
  };

  if (!editing && columns) {
    // Runs of narrow cards fill two independent columns, so a tall card leaves no hole beside it.
    const rows: { wide: BoardCard | null; columns: [BoardCard[], BoardCard[]]; heights: [number, number] }[] = [];
    for (const card of visible) {
      if (isWide(card)) {
        rows.push({ wide: card, columns: [[], []], heights: [0, 0] });
        continue;
      }
      let row = rows[rows.length - 1];
      if (!row || row.wide) rows.push((row = { wide: null, columns: [[], []], heights: [0, 0] }));
      const side = row.heights[1] < row.heights[0] ? 1 : 0;
      row.columns[side].push(card);
      row.heights[side] += card.tall ?? 1;
    }
    return (
      <div className="space-y-5">
        {rows.map((row) =>
          row.wide ? (
            <div key={row.wide.id}>{row.wide.content}</div>
          ) : (
            <div key={row.columns[0][0].id} className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
              {row.columns.map((column, i) => (
                <div key={i} className="min-w-0 space-y-5">
                  {column.map((c) => (
                    <div key={c.id}>{c.content}</div>
                  ))}
                </div>
              ))}
            </div>
          )
        )}
      </div>
    );
  }

  return (
    <>
      {editing && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-primary/50 bg-primary/5 p-3 text-sm">
          <span className="mr-auto text-muted">{columns ? 'Drag cards to reorder them, resize or hide them.' : 'Move or hide cards.'}</span>
          {hidden.map((c) => (
            <Button
              key={c.id}
              size="sm"
              variant="outline"
              onClick={() => void setPref(prefKey, { ...layout, hidden: layout.hidden.filter((id) => id !== c.id) })}
            >
              <Plus size={13} /> {c.title}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => void setPref(prefKey, DEFAULT_PREFS[prefKey])}>
            <RotateCcw size={13} /> Reset
          </Button>
          <Button size="sm" onClick={onDone}>
            Done
          </Button>
        </div>
      )}
      <div className={columns ? 'grid grid-cols-1 items-start gap-5 xl:grid-cols-2' : 'space-y-5'}>
        {visible.map((card, i) => (
          <div
            key={card.id}
            onDragEnter={() => dragging && dragging !== card.id && move(dragging, i)}
            onDragOver={(e) => dragging && e.preventDefault()}
            className={clsx('min-w-0', columns && isWide(card) && 'xl:col-span-2', dragging === card.id && 'opacity-40')}
          >
            {editing && (
              <div className="mb-1.5 flex items-center gap-1 px-1 text-xs text-muted">
                {columns && (
                  <span
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      setDragging(card.id);
                    }}
                    onDragEnd={() => setDragging(null)}
                    className="cursor-grab p-1"
                    aria-hidden
                  >
                    <GripVertical size={14} />
                  </span>
                )}
                <span className="mr-auto font-medium text-foreground">{card.title}</span>
                <BoardButton label={`Move ${card.title} up`} onClick={() => move(card.id, i - 1)} disabled={i === 0} icon={<ArrowUp size={14} />} />
                <BoardButton label={`Move ${card.title} down`} onClick={() => move(card.id, i + 1)} disabled={i === visible.length - 1} icon={<ArrowDown size={14} />} />
                {columns && (
                  <BoardButton
                    label={isWide(card) ? 'Make narrower' : 'Make wider'}
                    onClick={() => void setPref(prefKey, { ...layout, wide: { ...layout.wide, [card.id]: !isWide(card) } })}
                    icon={isWide(card) ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  />
                )}
                <BoardButton
                  label={`Hide ${card.title}`}
                  onClick={() => void setPref(prefKey, { ...layout, hidden: [...layout.hidden, card.id] })}
                  icon={<EyeOff size={14} />}
                />
              </div>
            )}
            <div className={clsx(editing && 'pointer-events-none')} aria-hidden={editing || undefined}>
              {card.content ?? <p className="rounded-2xl border border-dashed border-border p-5 text-sm text-muted">Nothing to show here right now.</p>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function BoardButton({ label, onClick, icon, disabled }: { label: string; onClick: () => void; icon: ReactNode; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label} className="rounded-md p-2 hover:bg-surface hover:text-foreground disabled:opacity-30">
      {icon}
    </button>
  );
}
