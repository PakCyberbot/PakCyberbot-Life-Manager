import type { MindMapColor, MindMapFill, MindMapNode, MindMapShapeKind } from '@life-manager/shared';
import { strokeColor, strokePath } from './mindmapGeometry';

// Shape outlines + the emoji palette for the mind-map editor. Every shape is a path in a fixed
// 0–100 × 0–100 box, rendered inside an <svg viewBox="0 0 100 100" preserveAspectRatio="none">
// sized to the node — so a shape stretches freely to whatever width/height the node is resized
// to, and the same path draws the editor node, the list preview, the picker icon, and the details
// popup alike.

function starPath(): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 === 0 ? 50 : 21;
    points.push(`${(50 + r * Math.cos(angle)).toFixed(2)} ${(52 + r * Math.sin(angle)).toFixed(2)}`);
  }
  return `M ${points.join(' L ')} Z`;
}

const SHAPE_PATHS: Record<MindMapShapeKind, string> = {
  rectangle: 'M 0 0 H 100 V 100 H 0 Z',
  rounded: 'M 14 0 H 86 Q 100 0 100 14 V 86 Q 100 100 86 100 H 14 Q 0 100 0 86 V 14 Q 0 0 14 0 Z',
  ellipse: 'M 50 0 A 50 50 0 1 1 50 100 A 50 50 0 1 1 50 0 Z',
  diamond: 'M 50 0 L 100 50 L 50 100 L 0 50 Z',
  triangle: 'M 50 0 L 100 100 L 0 100 Z',
  hexagon: 'M 25 0 L 75 0 L 100 50 L 75 100 L 25 100 L 0 50 Z',
  star: starPath(),
  parallelogram: 'M 20 0 L 100 0 L 80 100 L 0 100 Z',
  arrow: 'M 0 30 L 62 30 L 62 4 L 100 50 L 62 96 L 62 70 L 0 70 Z',
  heart: 'M 50 92 C 12 66 0 44 4 26 C 9 6 36 0 50 22 C 64 0 91 6 96 26 C 100 44 88 66 50 92 Z',
  speech: 'M 6 4 H 94 Q 98 4 98 8 V 66 Q 98 70 94 70 H 42 L 20 96 L 26 70 H 6 Q 2 70 2 66 V 8 Q 2 4 6 4 Z',
};

export const SHAPE_KINDS: { kind: MindMapShapeKind; label: string }[] = [
  { kind: 'rectangle', label: 'Rectangle' },
  { kind: 'rounded', label: 'Rounded box' },
  { kind: 'ellipse', label: 'Circle / ellipse' },
  { kind: 'diamond', label: 'Diamond (decision)' },
  { kind: 'triangle', label: 'Triangle' },
  { kind: 'hexagon', label: 'Hexagon' },
  { kind: 'star', label: 'Star' },
  { kind: 'parallelogram', label: 'Parallelogram' },
  { kind: 'arrow', label: 'Arrow' },
  { kind: 'heart', label: 'Heart' },
  { kind: 'speech', label: 'Speech bubble' },
];

/** Initial on-canvas size per shape — each picked to read naturally at its own proportions (a
 * circle round, an arrow long), resizable freely afterward. */
export const SHAPE_DEFAULT_SIZE: Record<MindMapShapeKind, [number, number]> = {
  rectangle: [160, 90],
  rounded: [160, 90],
  ellipse: [130, 130],
  diamond: [150, 120],
  triangle: [130, 115],
  hexagon: [150, 110],
  star: [130, 125],
  parallelogram: [170, 90],
  arrow: [170, 90],
  heart: [120, 110],
  speech: [180, 120],
};

/** Where a shape's label sits, as insets (percent of the node box) — the label is placed in the
 * shape's visually "usable" interior rather than the full bounding box (a triangle's text sits low,
 * a speech bubble's above its tail). */
export const SHAPE_LABEL_INSET: Record<MindMapShapeKind, { top: number; right: number; bottom: number; left: number }> = {
  rectangle: { top: 4, right: 4, bottom: 4, left: 4 },
  rounded: { top: 4, right: 6, bottom: 4, left: 6 },
  ellipse: { top: 15, right: 15, bottom: 15, left: 15 },
  diamond: { top: 25, right: 25, bottom: 25, left: 25 },
  triangle: { top: 45, right: 22, bottom: 4, left: 22 },
  hexagon: { top: 8, right: 18, bottom: 8, left: 18 },
  star: { top: 35, right: 30, bottom: 25, left: 30 },
  parallelogram: { top: 6, right: 18, bottom: 6, left: 18 },
  arrow: { top: 30, right: 30, bottom: 30, left: 4 },
  heart: { top: 22, right: 22, bottom: 30, left: 22 },
  speech: { top: 6, right: 6, bottom: 32, left: 6 },
};

export function shapePath(kind: MindMapShapeKind | undefined): string {
  return SHAPE_PATHS[kind ?? 'rounded'] ?? SHAPE_PATHS.rounded;
}

/** The filled + outlined shape, meant to sit inside an <svg viewBox="0 0 100 100"
 * preserveAspectRatio="none"> (or a nested one of the same viewBox). Opaque by design — an
 * underlying surface-colored fill first, then the color tint — so connection lines drawn
 * center-to-center underneath are hidden, same as text nodes. `fill: 'none'` (a boundary/outline
 * shape) deliberately skips both fill passes, keeping only the outline — anything behind it,
 * connector lines included, shows through, which is the point of using one as a boundary. */
export function ShapeBody({ kind, color, fill = 'solid' }: { kind: MindMapShapeKind | undefined; color: MindMapColor; fill?: MindMapFill }) {
  const d = shapePath(kind);
  return (
    <g>
      {fill !== 'none' && <path d={d} fill="rgb(var(--color-surface))" />}
      {fill !== 'none' && color !== 'default' && <path d={d} fill={strokeColor(color)} fillOpacity={0.18} />}
      <path
        d={d}
        fill="none"
        stroke={color === 'default' ? 'rgb(var(--color-muted))' : strokeColor(color)}
        strokeWidth={1.75}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
}

/** A `drawing` node's strokes, in its own native coordinates — place inside an
 * <svg viewBox={`0 0 ${drawingWidth} ${drawingHeight}`} preserveAspectRatio="none"> sized to the
 * node, so resizing the node scales the whole drawing (line widths included) as one object. */
export function DrawingStrokes({ node }: { node: MindMapNode }) {
  return (
    <>
      {(node.strokes ?? []).map((s) => (
        <path
          key={s.id}
          d={strokePath(s.points)}
          fill="none"
          stroke={strokeColor(s.color)}
          strokeWidth={s.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </>
  );
}

export function drawingViewBox(node: MindMapNode): string {
  return `0 0 ${node.drawingWidth || node.width || 1} ${node.drawingHeight || node.height || 1}`;
}

/** Small outline-only icon of a shape, for the picker. */
export function ShapeGlyph({ kind, size = 22 }: { kind: MindMapShapeKind; size?: number }) {
  return (
    <svg viewBox="-6 -6 112 112" width={size} height={size} preserveAspectRatio="none" className="overflow-visible">
      <path d={shapePath(kind)} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export const EMOJI_CATEGORIES: { label: string; emojis: string[] }[] = [
  {
    label: 'Smileys',
    emojis: ['😀', '😄', '😁', '😊', '🙂', '😉', '😍', '🤩', '😎', '🤓', '🤔', '🧐', '😮', '😴', '😅', '😂', '🥳', '😇', '😤', '😢', '😡', '🤯', '😬', '🙃'],
  },
  {
    label: 'Gestures',
    emojis: ['👍', '👎', '👏', '🙌', '👋', '🤝', '✌️', '🤞', '👌', '👉', '👈', '👆', '👇', '✋', '💪', '🙏', '✍️', '👀', '🧠', '❤️', '💔', '🫶', '🔥', '✨'],
  },
  {
    label: 'Ideas & work',
    emojis: ['💡', '🎯', '🚀', '📈', '📉', '📊', '🗂️', '📌', '📍', '📝', '✅', '❌', '⚠️', '❓', '❗', '🔑', '🔒', '⏰', '⏳', '📅', '🧩', '🛠️', '⚙️', '🏆'],
  },
  {
    label: 'Tech',
    emojis: ['💻', '🖥️', '📱', '⌨️', '🖱️', '💾', '🗄️', '🌐', '📡', '🔌', '🔋', '🤖', '👾', '🛡️', '🔐', '🐛', '🧪', '🔬', '📦', '☁️', '🧬', '🎮', '🕹️', '📷'],
  },
  {
    label: 'Money & life',
    emojis: ['💰', '💵', '💳', '🏦', '🏠', '🚗', '✈️', '🧳', '🛒', '🎁', '📚', '🎓', '🏋️', '🧘', '🍎', '☕', '🍽️', '🩺', '💊', '😴', '🎵', '🎬', '🎨', '⚽'],
  },
  {
    label: 'Nature',
    emojis: ['🌱', '🌳', '🌸', '🌻', '🍀', '🌍', '🌙', '⭐', '🌟', '☀️', '🌈', '⛅', '🌧️', '❄️', '🌊', '⛰️', '🐱', '🐶', '🦁', '🦉', '🐝', '🦋', '🐢', '🐬'],
  },
  {
    label: 'Symbols',
    emojis: ['➡️', '⬅️', '⬆️', '⬇️', '↔️', '🔄', '➕', '➖', '✖️', '💯', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🔺', '🔻', '🔷', '🔶', '♾️', '🆕'],
  },
];
