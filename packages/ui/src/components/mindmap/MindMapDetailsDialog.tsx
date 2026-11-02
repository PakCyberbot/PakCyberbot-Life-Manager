import { useState } from 'react';
import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { getApi } from '@life-manager/core';
import type { MindMapEdge, MindMapNode, MindMapShapeKind } from '@life-manager/shared';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Field, Input, Textarea } from '../ui/FormControls';
import { FONT_SIZE_PX, nodeBackground, nodeBorder } from './mindmapGeometry';
import { DrawingStrokes, drawingViewBox, SHAPE_KINDS, ShapeBody, ShapeGlyph } from './mindmapShapes';
import { LinkCard, normalizeUrl, REF_META, RefCard, useLinkPreview, type ResolvedRef } from './mindmapRefs';
import { isRichText, plainFirstLine, renderMindMapMarkdown } from './mindmapMarkdown';

const TYPE_LABEL: Record<MindMapNode['type'], string> = {
  text: 'Idea',
  image: 'Image',
  emoji: 'Emoji',
  shape: 'Shape',
  drawing: 'Drawing',
  link: 'Link',
  ref: 'Linked item',
};

/** "Open more details about an object": a large view of the object itself (an image at full
 * stored resolution, a drawing/shape/emoji scaled up) plus fields that don't fit on the canvas —
 * free-form notes, an optional link, the label (text/shape), the shape outline (shape), and the
 * list of ideas it's connected to (each one jumps to that idea on the canvas). All edits apply
 * together on Save, as one undo step. */
export function MindMapDetailsDialog({
  node,
  nodes,
  edges,
  onClose,
  onSave,
  onJumpTo,
  onEditDrawing,
  onDelete,
  resolved,
  onOpen,
  readOnly = false,
}: {
  /** Viewer mode (mobile): everything shown as plain content — notes rendered as Markdown, the
   * link as a tappable preview card — with no inputs, Save, Delete, or Edit drawing. */
  readOnly?: boolean;
  node: MindMapNode;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  onClose: () => void;
  onSave: (patch: Partial<MindMapNode>) => void;
  onJumpTo: (id: string) => void;
  onEditDrawing: () => void;
  onDelete: () => void;
  /** ref cards: the live item this card points at. */
  resolved?: ResolvedRef;
  /** link/ref cards: open the page / jump to the item's own screen. */
  onOpen?: () => void;
}) {
  const hasLabel = node.type === 'text' || node.type === 'shape';
  const [label, setLabel] = useState(node.text ?? '');
  const [notes, setNotes] = useState(node.notes ?? '');
  const [link, setLink] = useState(node.link ?? '');
  const [shapeKind, setShapeKind] = useState<MindMapShapeKind>(node.shapeKind ?? 'rounded');
  const linkPreview = useLinkPreview(link);

  const connected = edges
    .filter((e) => e.from === node.id || e.to === node.id)
    .map((e) => {
      const otherId = e.from === node.id ? e.to : e.from;
      return { edge: e, other: nodes.find((n) => n.id === otherId), outgoing: e.from === node.id };
    })
    .filter((c): c is { edge: MindMapEdge; other: MindMapNode; outgoing: boolean } => !!c.other);

  const save = () => {
    if (readOnly) {
      onClose();
      return;
    }
    const patch: Partial<MindMapNode> = {};
    if (hasLabel && label !== (node.text ?? '')) patch.text = label;
    if (notes.trim() !== (node.notes ?? '')) patch.notes = notes.trim() || undefined;
    const trimmedLink = link.trim();
    if (trimmedLink !== (node.link ?? '')) patch.link = trimmedLink || undefined;
    if (node.type === 'shape' && shapeKind !== (node.shapeKind ?? 'rounded')) patch.shapeKind = shapeKind;
    if (Object.keys(patch).length) onSave(patch);
    onClose();
  };

  const openLink = () => {
    let url = link.trim();
    if (!url) return;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
    void getApi().system.openExternal(url);
  };

  return (
    <Dialog
      open
      onClose={save}
      title={node.type === 'ref' && node.refType ? `${REF_META[node.refType].label} details` : `${TYPE_LABEL[node.type]} details`}
      className="max-w-2xl"
    >
      <div className="space-y-4">
        {/* "safe center": centered when it fits, but a long text idea scrolls from its top instead
            of being clipped above the box where it can't be scrolled to. */}
        <div
          className="flex max-h-[45vh] min-h-[120px] overflow-auto rounded-xl border border-border bg-background p-4"
          style={{ alignItems: 'safe center', justifyContent: 'safe center' }}
        >
          {node.type === 'link' ? (
            <div className="w-full max-w-sm">
              <LinkCard url={node.url ?? ''} title={node.text} image={node.src} favicon={node.favicon} />
            </div>
          ) : node.type === 'ref' ? (
            <div className="w-full max-w-sm">
              <RefCard node={node} resolved={resolved ?? { title: node.text ?? '', subtitle: node.subtitle, missing: false }} />
            </div>
          ) : (
            <LargePreview node={node} label={label} shapeKind={shapeKind} />
          )}
        </div>

        {onOpen && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-background px-3 py-2">
            <p className="min-w-0 truncate text-xs text-muted">
              {node.type === 'link' ? node.url : resolved?.unavailableHere ?? 'Jump to it in its own section.'}
            </p>
            <Button
              size="sm"
              onClick={() => {
                save();
                onOpen();
              }}
            >
              <ExternalLink size={14} /> Open
            </Button>
          </div>
        )}

        {readOnly && (
          <ReadOnlyExtras node={node} label={hasLabel ? label : ''} />
        )}

        {!readOnly && node.type === 'shape' && (
          <Field label="Shape">
            <div className="flex flex-wrap gap-1">
              {SHAPE_KINDS.map(({ kind, label: kindLabel }) => (
                <button
                  key={kind}
                  type="button"
                  title={kindLabel}
                  onClick={() => setShapeKind(kind)}
                  className={clsx(
                    'flex h-9 w-9 items-center justify-center rounded-lg border transition-colors',
                    shapeKind === kind ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted hover:text-foreground'
                  )}
                >
                  <ShapeGlyph kind={kind} size={20} />
                </button>
              ))}
            </div>
          </Field>
        )}

        {!readOnly && hasLabel && (
          <Field label={node.type === 'shape' ? 'Label (Markdown)' : 'Idea (Markdown)'}>
            <Textarea value={label} onChange={(e) => setLabel(e.target.value)} rows={4} placeholder="What's this idea? # heading, - list, **bold**…" />
          </Field>
        )}

        {!readOnly && (
        <>
        <Field label="Notes & details (Markdown)">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={6}
            placeholder="Expand on it — context, reasoning, next steps, sources…"
          />
        </Field>

        <Field label="Link (optional)">
          <div className="flex gap-2">
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" className="flex-1" />
            <Button variant="outline" size="sm" onClick={openLink} disabled={!link.trim()} type="button">
              <ExternalLink size={14} /> Open
            </Button>
          </div>
          {linkPreview.url && (
            <div className="mt-2 max-w-xs">
              <LinkCard
                url={linkPreview.url}
                title={linkPreview.preview?.title}
                image={linkPreview.preview?.image}
                favicon={linkPreview.preview?.favicon}
                pending={linkPreview.loading}
              />
            </div>
          )}
        </Field>
        </>
        )}

        {connected.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Connected to</p>
            <div className="flex flex-wrap gap-1.5">
              {connected.map(({ edge, other, outgoing }) => {
                // `outgoing`: this node is edge.from, `other` is edge.to. arrowEnd sits at `to`,
                // arrowStart at `from` — map both onto "points toward other" / "points toward this
                // node" regardless of which side of the edge we're looking from.
                const towardOther = outgoing ? edge.arrowEnd : edge.arrowStart;
                const towardThis = outgoing ? edge.arrowStart : edge.arrowEnd;
                const glyph = towardOther && towardThis ? '↔ ' : towardOther ? '→ ' : towardThis ? '← ' : '';
                return (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => {
                      save();
                      onJumpTo(other.id);
                    }}
                    className="max-w-[14rem] truncate rounded-full border border-border bg-background px-2.5 py-1 text-xs hover:border-primary hover:text-primary"
                    title="Show on the canvas"
                  >
                    {glyph}
                    {summarize(other)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {readOnly ? (
          <div className="flex justify-end border-t border-border pt-3">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : (
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <div className="flex gap-2">
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onDelete();
                onClose();
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
            {node.type === 'drawing' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  save();
                  onEditDrawing();
                }}
              >
                <Pencil size={14} /> Edit drawing
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" onClick={save}>
              Save
            </Button>
          </div>
        </div>
        )}
      </div>
    </Dialog>
  );
}

/** Viewer-mode body: the full label (shapes/text, Markdown-rendered — the canvas may clip a long
 * one), notes as Markdown, and the attached link as a tappable preview card. */
function ReadOnlyExtras({ node, label }: { node: MindMapNode; label: string }) {
  const url = node.link ? normalizeUrl(node.link) : null;
  const linkPreview = useLinkPreview(url ?? '');
  const hasAny = !!(label.trim() || node.notes || url);
  if (!hasAny) return null;
  return (
    <div className="space-y-3">
      {node.type === 'shape' && label.trim() && (
        <div className="rounded-lg bg-background px-3 py-2.5 text-sm">{renderMindMapMarkdown(label)}</div>
      )}
      {node.notes && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Notes</p>
          <div className="whitespace-pre-wrap break-words rounded-lg bg-background px-3 py-2.5 text-sm">{renderMindMapMarkdown(node.notes)}</div>
        </div>
      )}
      {url && (
        <button type="button" className="block w-full max-w-xs text-left" onClick={() => void getApi().system.openExternal(url)}>
          <LinkCard url={url} title={linkPreview.preview?.title} image={linkPreview.preview?.image} favicon={linkPreview.preview?.favicon} pending={linkPreview.loading} />
        </button>
      )}
    </div>
  );
}

function summarize(n: MindMapNode): string {
  if (n.type === 'link') return n.text || n.url || 'Link';
  if (n.type === 'ref') return n.text || (n.refType ? REF_META[n.refType].label : 'Linked item');
  if (n.type === 'image') return plainFirstLine(n.notes) || 'Image';
  if (n.type === 'drawing') return plainFirstLine(n.notes) || 'Drawing';
  if (n.type === 'emoji') return n.text || 'Emoji';
  return plainFirstLine(n.text) || (n.type === 'shape' ? 'Shape' : 'Empty idea');
}

function LargePreview({ node, label, shapeKind }: { node: MindMapNode; label: string; shapeKind: MindMapShapeKind }) {
  if (node.type === 'image') {
    return <img src={node.src} alt="" className="max-h-[40vh] max-w-full rounded-lg object-contain" />;
  }
  if (node.type === 'emoji') {
    return <span style={{ fontSize: 120, lineHeight: 1 }}>{node.text}</span>;
  }
  // Scaled to fit the preview box while keeping the object's own proportions.
  const scale = Math.min(1.8, 520 / Math.max(node.width, 1), 300 / Math.max(node.height, 1));
  const w = node.width * scale;
  const h = node.height * scale;
  if (node.type === 'drawing') {
    return (
      <svg viewBox={drawingViewBox(node)} width={w} height={h} preserveAspectRatio="none" className="overflow-visible">
        <DrawingStrokes node={node} />
      </svg>
    );
  }
  if (node.type === 'shape') {
    return (
      <div className="relative" style={{ width: w, height: h }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <ShapeBody kind={shapeKind} color={node.color} fill={node.fill} />
        </svg>
        <div
          className="absolute inset-0 flex items-center justify-center whitespace-pre-wrap break-words p-[12%] text-center text-foreground"
          style={{ fontSize: FONT_SIZE_PX[node.fontSize ?? 'md'] * Math.min(scale, 1.4) }}
        >
          {label ? renderMindMapMarkdown(label) : null}
        </div>
      </div>
    );
  }
  return (
    <div
      className={clsx(
        'max-w-md whitespace-pre-wrap break-words px-4 py-3 text-foreground',
        isRichText(label) ? 'text-left' : 'text-center',
        node.shape === 'pill' ? 'rounded-full' : 'rounded-xl'
      )}
      style={{
        fontSize: FONT_SIZE_PX[node.fontSize ?? 'md'] * 1.3,
        background: node.shape === 'plain' ? undefined : nodeBackground(node.color),
        border: node.shape === 'plain' ? undefined : `1.5px solid ${nodeBorder(node.color)}`,
      }}
    >
      {label ? renderMindMapMarkdown(label) : <span className="italic text-muted">Empty idea</span>}
    </div>
  );
}
