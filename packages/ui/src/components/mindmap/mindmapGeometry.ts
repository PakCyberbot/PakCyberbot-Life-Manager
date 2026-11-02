import type { MindMapColor, MindMapData, MindMapFontSize, MindMapNode } from '@life-manager/shared';

// Pure helpers shared by MindMapEditor (the live canvas) and MindMapPreview (the static list
// thumbnail) — nothing in here touches React or the DOM except the image loader at the bottom.

/** Palette key → the theme's own CSS variable, so every element follows light/dark mode the same
 * way the rest of the app's accent colors already do (see index.css's --color-* variables). */
const COLOR_VARS: Record<MindMapColor, string> = {
  default: '--color-muted',
  violet: '--color-accent-goals',
  blue: '--color-accent-calendar',
  amber: '--color-accent-tasks',
  emerald: '--color-accent-money',
  rose: '--color-accent-library',
  teal: '--color-accent-health',
  ink: '--color-foreground',
};

export const MINDMAP_COLORS: MindMapColor[] = ['default', 'violet', 'blue', 'amber', 'emerald', 'rose', 'teal', 'ink'];

export function strokeColor(color: MindMapColor): string {
  return `rgb(var(${COLOR_VARS[color] ?? COLOR_VARS.default}))`;
}

/** An opaque node background: a translucent tint of the node's color layered over the surface
 * color — opaque on purpose, so connection lines drawn center-to-center underneath a node are
 * hidden by it rather than showing through. */
export function nodeBackground(color: MindMapColor): string {
  if (color === 'default') return 'rgb(var(--color-surface))';
  const v = COLOR_VARS[color] ?? COLOR_VARS.default;
  return `linear-gradient(rgb(var(${v}) / 0.16), rgb(var(${v}) / 0.16)), rgb(var(--color-surface))`;
}

export function nodeBorder(color: MindMapColor): string {
  if (color === 'default') return 'rgb(var(--color-border))';
  return `rgb(var(${COLOR_VARS[color] ?? COLOR_VARS.default}) / 0.7)`;
}

export const FONT_SIZE_PX: Record<MindMapFontSize, number> = { sm: 12, md: 14, lg: 18, xl: 24, xxl: 32 };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function pointInRect(px: number, py: number, r: Rect): boolean {
  return px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height;
}

/** True if two rects overlap at all (used by the marquee/rubber-band multi-select). */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** A smooth curve between two nodes' centers — horizontal S-curve when they're mostly side by side
 * (the usual mind-map branch), vertical when mostly stacked. Drawn under the nodes, which are
 * opaque, so it reads as connecting their edges without needing border-intersection math. */
export function edgePath(a: Rect, b: Rect): string {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return curveBetween(ax, ay, bx, by);
}

export function curveBetween(ax: number, ay: number, bx: number, by: number): string {
  const dx = bx - ax;
  const dy = by - ay;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const c = dx / 2;
    return `M ${ax} ${ay} C ${ax + c} ${ay}, ${bx - c} ${by}, ${bx} ${by}`;
  }
  const c = dy / 2;
  return `M ${ax} ${ay} C ${ax} ${ay + c}, ${bx} ${by - c}, ${bx} ${by}`;
}

function arrowTip(tip: Rect, dx: number, dy: number, size: number): string {
  const half = size / 2;
  const tx = tip.x + tip.width / 2;
  const ty = tip.y + tip.height / 2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const dir = dx >= 0 ? 1 : -1;
    const tipX = tx - dir * (tip.width / 2);
    return `M ${tipX} ${ty} L ${tipX - dir * size} ${ty - half} L ${tipX - dir * size} ${ty + half} Z`;
  }
  const dir = dy >= 0 ? 1 : -1;
  const tipY = ty - dir * (tip.height / 2);
  return `M ${tx} ${tipY} L ${tx - half} ${tipY - dir * size} L ${tx + half} ${tipY - dir * size} Z`;
}

/** Arrowhead for an edge drawn by edgePath(a, b), tip resting on the chosen end's border (not its
 * center, which is hidden under the opaque node) — `end: 'b'` (the default, and the only option
 * before per-end arrows existed) points in the a→b direction and sits at b; `end: 'a'` is the
 * mirror image, pointing b→a and sitting at a, for an arrowhead at the start of the connection.
 * The curve's last control point sits purely horizontal or purely vertical from the tip node's
 * center (see curveBetween), so it always arrives along that axis — the tip is just that node's
 * center pushed back to the border along it. */
export function arrowHeadPath(a: Rect, b: Rect, size: number, end: 'a' | 'b' = 'b'): string {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return end === 'b' ? arrowTip(b, bx - ax, by - ay, size) : arrowTip(a, ax - bx, ay - by, size);
}

/** Freehand stroke → a smoothed SVG path (quadratic curves through segment midpoints), which reads
 * as a natural pen line rather than a jagged polyline. A single point draws as a dot. */
export function strokePath(points: number[]): string {
  if (points.length < 2) return '';
  if (points.length === 2) return `M ${points[0]} ${points[1]} L ${points[0] + 0.01} ${points[1]}`;
  let d = `M ${points[0]} ${points[1]}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const mx = (points[i] + points[i + 2]) / 2;
    const my = (points[i + 1] + points[i + 3]) / 2;
    d += ` Q ${points[i]} ${points[i + 1]} ${mx} ${my}`;
  }
  d += ` L ${points[points.length - 2]} ${points[points.length - 1]}`;
  return d;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** True if (px, py) is within `radius` of any segment of a flat [x0,y0,x1,y1,…] point list. */
export function pointNearStroke(px: number, py: number, points: number[], radius: number): boolean {
  if (points.length === 2) return Math.hypot(px - points[0], py - points[1]) <= radius;
  for (let i = 0; i < points.length - 2; i += 2) {
    if (distToSegment(px, py, points[i], points[i + 1], points[i + 2], points[i + 3]) <= radius) return true;
  }
  return false;
}

/** World-space bounding box of everything on the canvas, or null for an empty map. */
export function contentBounds(data: Pick<MindMapData, 'nodes' | 'strokes'>): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of data.nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  for (const s of data.strokes) {
    const half = s.width / 2;
    for (let i = 0; i < s.points.length; i += 2) {
      minX = Math.min(minX, s.points[i] - half);
      minY = Math.min(minY, s.points[i + 1] - half);
      maxX = Math.max(maxX, s.points[i] + half);
      maxY = Math.max(maxY, s.points[i + 1] + half);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function nodeRect(n: MindMapNode): Rect {
  return { x: n.x, y: n.y, width: n.width, height: n.height };
}

// --- Images -----------------------------------------------------------------------------------
// Every image dropped/pasted/picked onto a map is inlined as a data: URI (same convention as every
// other image in this app), so it's downscaled first — a phone photo straight off the camera can be
// 5–10MB, which would bloat the database and every Drive sync of it for no visible benefit at the
// sizes a mind map displays an image at.

const MAX_IMAGE_SIDE = 1200;
const MAX_DISPLAY_SIDE = 320;

export interface PreparedImage {
  src: string;
  /** Initial on-canvas display size (the stored image itself may be larger, for crisp zooming). */
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = url;
  });
}

/** Read via FileReader as a data: URI, deliberately not URL.createObjectURL — desktop's CSP
 * (apps/desktop/index.html) allows `img-src 'self' data:` only, so a blob: URL would be refused. */
function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read that image.'));
    reader.readAsDataURL(blob);
  });
}

export async function prepareImage(source: Blob | string, maxSide = MAX_IMAGE_SIDE): Promise<PreparedImage> {
  const url = typeof source === 'string' ? source : await blobToDataUri(source);
  const img = await loadImage(url);
  const naturalW = img.naturalWidth || 1;
  const naturalH = img.naturalHeight || 1;
  const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(naturalW * scale));
  canvas.height = Math.max(1, Math.round(naturalH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process that image.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  // WebP keeps transparency and compresses well; fall back to JPEG if this engine can't encode it
  // (toDataURL silently returns PNG for an unsupported type, so check what actually came back).
  let src = canvas.toDataURL('image/webp', 0.85);
  if (!src.startsWith('data:image/webp')) src = canvas.toDataURL('image/jpeg', 0.85);

  const displayScale = Math.min(1, MAX_DISPLAY_SIDE / Math.max(naturalW, naturalH));
  return { src, width: Math.round(naturalW * displayScale), height: Math.round(naturalH * displayScale) };
}
