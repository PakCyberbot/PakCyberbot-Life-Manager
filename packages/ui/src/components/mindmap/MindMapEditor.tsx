import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpToLine,
  Check,
  CheckSquare,
  ChevronsUpDown,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  Hand,
  ImagePlus,
  Info,
  Link2,
  Network,
  Maximize2,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Shapes,
  Smile,
  Spline,
  Square,
  StickyNote,
  Target,
  Trash2,
  Type,
  Undo2,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import clsx from 'clsx';
import { getApi, showToast, useGoalsStore, useLocalPathsStore, useTasksStore } from '@life-manager/core';
import {
  arrangeNodes,
  newId,
  type MindMapAlign,
  type MindMapColor,
  type MindMapData,
  type MindMapEdge,
  type MindMapFontSize,
  type MindMapLabelPosition,
  type MindMapNode,
  type MindMapNodeShape,
  type MindMapRefType,
  type MindMapShapeKind,
  type MindMapStroke,
  type MindMapViewport,
} from '@life-manager/shared';
import {
  arrowHeadPath,
  contentBounds,
  curveBetween,
  edgePath,
  FONT_SIZE_PX,
  MINDMAP_COLORS,
  nodeBackground,
  nodeBorder,
  nodeRect,
  pointInRect,
  pointNearStroke,
  prepareImage,
  rectsIntersect,
  strokeColor,
  strokePath,
  type Rect,
} from './mindmapGeometry';
import {
  DrawingStrokes,
  drawingViewBox,
  EMOJI_CATEGORIES,
  SHAPE_DEFAULT_SIZE,
  SHAPE_KINDS,
  SHAPE_LABEL_INSET,
  ShapeBody,
  ShapeGlyph,
} from './mindmapShapes';
import { MindMapDetailsDialog } from './MindMapDetailsDialog';
import { PrintSheet, type ExportKind } from './exportMap';
import { isRichText, plainFirstLine, renderMindMapMarkdown } from './mindmapMarkdown';
import { MindMapInsertDialog, type PickedRef } from './MindMapInsertDialog';
import {
  fetchLinkPreview,
  LinkCard,
  normalizeUrl,
  RefCard,
  resolveRef,
  useMindMapRefData,
  type LinkPreview,
  type ResolvedRef,
} from './mindmapRefs';

// A free-form mind-map canvas, shared by desktop's MindMapsScreen and mobile's MindMapsView —
// built entirely on Pointer Events (one code path for mouse, pen, and touch) so it isn't tied to
// either platform. Layout: a single transformed "world" layer (CSS translate + scale = the
// viewport's pan/zoom) holding one SVG for connections/in-progress pen strokes underneath
// absolutely-positioned HTML divs for every object — HTML so text gets real wrapping/editing, SVG
// underneath so lines can be hit-tested and drawn cheaply. Text/shape/image objects are opaque,
// so a connection drawn center-to-center reads as joining their edges.
//
// Five object types (MindMapNode.type): text ideas, images, emojis, geometric shapes with an
// optional label, and drawings. A pen session collects loose strokes (MindMapData.strokes) while
// you draw, then groups them into ONE `drawing` object when you finish (Done, Esc, or switching
// tool) — so a sketch moves/resizes/connects like any other object rather than staying a pile of
// separate lines. Double-click a drawing to ungroup it back into the pen and keep drawing.
//
// Every pointer interaction goes through one handler on the container (not per-element handlers):
// what was pressed is found via closest('[data-…]') on the event target, so pointer capture,
// pinch-zoom, and tool switching all live in one place instead of fighting across many. Anything
// inside `[data-ui]` (toolbars, pickers, the details dialog) is left alone entirely.
//
// Content edits go through an undo/redo history; viewport pan/zoom does not. The parent gets every
// change via onChange(data, contentChanged) and decides how/when to persist.

type Tool = 'select' | 'pan' | 'text' | 'pen' | 'connect' | 'eraser';
type Selection = { kind: 'node' | 'edge' | 'stroke'; id: string } | null;
type Content = Pick<MindMapData, 'nodes' | 'edges' | 'strokes'>;
type ResizeMode = 'width' | 'aspect' | 'free';
type Panel = 'emoji' | 'shapes' | 'export' | null;

type Interaction =
  | {
      kind: 'pan';
      startX: number;
      startY: number;
      origin: MindMapViewport;
      /** Read-only mode only: what was under the pointer, for a tap (a press that never moved). */
      tap?: { nodeId: string | null; handle?: string; url?: string; doubleTap: boolean };
    }
  | { kind: 'drag-node'; id: string; offsetX: number; offsetY: number }
  /** Dragging any member of the current marquee multi-selection moves the whole group by the same
   * delta — each node's own starting position is snapshotted up front rather than storing a
   * per-node offset, since the delta (not an absolute position) is what's reapplied every frame. */
  | { kind: 'drag-group'; startWorldX: number; startWorldY: number; starts: Map<string, { x: number; y: number }> }
  | { kind: 'resize-node'; id: string; startX: number; startY: number; startWidth: number; startHeight: number; mode: ResizeMode }
  | { kind: 'draw' }
  | { kind: 'connect'; fromId: string; viaHandle: boolean }
  | { kind: 'erase' }
  /** Rubber-band select on empty canvas — world-space drag rectangle (not yet normalized to a
   * top-left/width/height Rect; see the live `marqueeRect` state for that). */
  | { kind: 'marquee'; startX: number; startY: number }
  | { kind: 'pinch'; startDist: number; startZoom: number; worldX: number; worldY: number }
  | null;

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const HISTORY_LIMIT = 100;
const DEFAULT_TEXT_WIDTH = 180;
const DEFAULT_EMOJI_SIZE = 72;
const DEFAULT_CARD_WIDTH = 230;
const DOUBLE_TAP_MS = 350;
const STROKE_WIDTHS = [2, 4, 8];
const BIG = 50000; // half-extent of the SVG layer — see the <svg> below for why it's oversized

const TOOLS: { id: Tool; label: string; key: string; icon: typeof MousePointer2 }[] = [
  { id: 'select', label: 'Select & move', key: 'V', icon: MousePointer2 },
  { id: 'pan', label: 'Pan', key: 'H', icon: Hand },
  { id: 'text', label: 'Add text', key: 'T', icon: Type },
  { id: 'pen', label: 'Draw — strokes group into one object when you finish', key: 'P', icon: Pencil },
  { id: 'connect', label: 'Connect objects', key: 'C', icon: Spline },
  { id: 'eraser', label: 'Erase pen strokes (also inside drawings)', key: 'E', icon: Eraser },
];

const TOOL_CURSOR: Record<Tool, string> = {
  select: 'default',
  pan: 'grab',
  text: 'text',
  pen: 'crosshair',
  connect: 'crosshair',
  eraser: 'cell',
};

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Types whose height follows their content (measured back into the doc after render). */
const isCard = (n: Pick<MindMapNode, 'type'> | null | undefined) => n?.type === 'link' || n?.type === 'ref';

/** Text always follows its content's height; link/ref cards do too until resized by hand
 * (`fixedHeight`), after which they keep the height they were given. */
const isAutoHeight = (n: MindMapNode) => n.type === 'text' || (isCard(n) && !n.fixedHeight);

const resizeModeFor = (n: MindMapNode): ResizeMode =>
  n.type === 'text' ? 'width' : n.type === 'shape' || isCard(n) ? 'free' : 'aspect';

const isLabelled = (n: MindMapNode | null | undefined) => n?.type === 'text' || n?.type === 'shape';

/** A pasted/dropped piece of text that's *only* a web address (nothing else around it). */
function asStandaloneUrl(text: string): string | null {
  const t = text.trim();
  if (!/^(https?:\/\/|www\.)\S+$/i.test(t)) return null;
  return normalizeUrl(t);
}

function removeNodeFrom(content: Content, id: string): Content {
  return {
    ...content,
    nodes: content.nodes.filter((n) => n.id !== id),
    edges: content.edges.filter((e) => e.from !== id && e.to !== id),
  };
}

export function MindMapEditor({
  initialData,
  onChange,
  onOpenReference,
  allowLocalPaths = false,
  exportName,
  onExportAll,
  readOnly = false,
  className,
}: {
  /** A viewer, not an editor (mobile): pan/zoom/pinch only — taps open links and cards and show an
   * object's details, nothing can be added, moved, or changed. */
  readOnly?: boolean;
  initialData: MindMapData;
  /** `contentChanged` is false for viewport-only changes (pan/zoom) — see useMindMapsStore.saveData's `touch`. */
  onChange: (data: MindMapData, contentChanged: boolean) => void;
  /** Opens a `ref` card's real item (navigating to its screen) — platform-specific, so supplied by
   * each app's screen. May return an error message to show (e.g. "only opens on <host>"). */
  onOpenReference?: (node: MindMapNode) => Promise<string | void> | string | void;
  /** Whether the insert dialog offers linking a file/folder on this computer (desktop only). */
  allowLocalPaths?: boolean;
  /** The file name for exporting as a picture or PDF; without it there's no export button. */
  exportName?: string;
  /** Saves the map with every picture and file on it. */
  onExportAll?: () => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [doc, setDoc] = useState<Content>(() => ({
    nodes: initialData.nodes,
    edges: initialData.edges,
    strokes: initialData.strokes,
  }));
  const docRef = useRef(doc);
  const [viewport, setViewportState] = useState<MindMapViewport>(initialData.viewport);
  const viewportRef = useRef(viewport);

  const [tool, setToolState] = useState<Tool>('select');
  const [selection, setSelection] = useState<Selection>(null);
  /** Marquee-selected node ids — separate from `selection` (which only ever holds one id) rather
   * than folding "one" and "many" into a single shape, since almost every other piece of state
   * (the single-object toolbar, details popup, editing) is inherently single-target anyway; only
   * drag-to-move and delete need to act on a group, and both check this set directly. */
  const [multiSelection, setMultiSelection] = useState<Set<string>>(new Set());
  const [marqueeRect, setMarqueeRect] = useState<Rect | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [emojiCategory, setEmojiCategory] = useState(0);
  const [penColor, setPenColor] = useState<MindMapColor>('ink');
  const [penWidth, setPenWidth] = useState(4);
  const [liveStroke, setLiveStroke] = useState<number[] | null>(null);
  const [liveConnect, setLiveConnect] = useState<{ fromId: string; x: number; y: number } | null>(null);
  const [draftCount, setDraftCount] = useState(0);
  const [, setHistoryVersion] = useState(0);
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [insertOpen, setInsertOpen] = useState(false);
  const [pendingLinkIds, setPendingLinkIds] = useState<Set<string>>(new Set());
  const insertCount = useRef(0);

  // Live data behind `ref` cards — only the stores this map's own cards need (or all of them while
  // the insert dialog is open, to list everything that can be added).
  const refTypes = useMemo(
    () => new Set(doc.nodes.filter((n) => n.type === 'ref' && n.refType).map((n) => n.refType as MindMapRefType)),
    [doc.nodes]
  );
  const refData = useMindMapRefData(refTypes, insertOpen);
  useEffect(() => {
    void useLocalPathsStore.getState().locate(initialData.nodes.filter((n) => n.refType === 'localPath').map((n) => n.url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const past = useRef<Content[]>([]);
  const future = useRef<Content[]>([]);
  const interaction = useRef<Interaction>(null);
  const transientBefore = useRef<Content | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef<{ time: number; x: number; y: number; target: string } | null>(null);
  const spaceHeld = useRef(false);
  const liveStrokeRef = useRef<number[]>([]);
  /** Ids of the loose strokes drawn in the current pen session — grouped into one drawing object
   * by finalizeDraft(). Loose strokes from before (older maps) are left alone. */
  const draftIds = useRef(new Set<string>());
  /** When a drawing is reopened for editing (double-click), the original object minus its strokes —
   * so regrouping keeps its id (connections stay attached), notes, link, and color. */
  const reopenedDrawing = useRef<MindMapNode | null>(null);
  /** Set when a node is created and immediately opened for editing — if the user then leaves it
   * empty, the creation is rolled back entirely (no blank node, no dangling history entry). */
  const justCreated = useRef<{ id: string; before: Content } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // --- state plumbing --------------------------------------------------------------------------

  const emit = useCallback((contentChanged: boolean) => {
    onChangeRef.current({ version: 1, ...docRef.current, viewport: viewportRef.current }, contentChanged);
  }, []);

  const applyDoc = useCallback((next: Content) => {
    docRef.current = next;
    setDoc(next);
  }, []);

  const bumpHistory = () => setHistoryVersion((v) => v + 1);

  /** A discrete, undoable content change. */
  const commit = useCallback(
    (next: Content) => {
      past.current.push(docRef.current);
      if (past.current.length > HISTORY_LIMIT) past.current.shift();
      future.current = [];
      applyDoc(next);
      bumpHistory();
      emit(true);
    },
    [applyDoc, emit]
  );

  /** Continuous changes (dragging, resizing, erasing) update live without a history entry per
   * frame, then land as one undo step when the gesture ends. */
  const beginTransient = () => {
    transientBefore.current = docRef.current;
  };
  const endTransient = () => {
    const before = transientBefore.current;
    transientBefore.current = null;
    if (before && before !== docRef.current) {
      past.current.push(before);
      if (past.current.length > HISTORY_LIMIT) past.current.shift();
      future.current = [];
      bumpHistory();
      emit(true);
    }
  };

  const setViewport = useCallback(
    (next: MindMapViewport) => {
      viewportRef.current = next;
      setViewportState(next);
      emit(false);
    },
    [emit]
  );

  const resetTransientUi = () => {
    setSelection(null);
    setMultiSelection(new Set());
    setEditingId(null);
    setDetailsId(null);
    // Undoing a stroke mid-drawing should just drop that stroke from the session, not end the
    // session — keep tracking whichever of this session's strokes still exist after the jump.
    const present = new Set(docRef.current.strokes.map((s) => s.id));
    draftIds.current = new Set([...draftIds.current].filter((id) => present.has(id)));
    if (draftIds.current.size === 0) reopenedDrawing.current = null;
    setDraftCount(draftIds.current.size);
  };

  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(docRef.current);
    applyDoc(prev);
    resetTransientUi();
    bumpHistory();
    emit(true);
  };

  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(docRef.current);
    applyDoc(next);
    resetTransientUi();
    bumpHistory();
    emit(true);
  };

  // --- coordinates -----------------------------------------------------------------------------

  const toWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    const vp = viewportRef.current;
    return { x: (clientX - rect.left - vp.x) / vp.zoom, y: (clientY - rect.top - vp.y) / vp.zoom };
  };

  const viewportCenterWorld = () => {
    const rect = containerRef.current!.getBoundingClientRect();
    return toWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  const zoomAt = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vp = viewportRef.current;
      const zoom = clampZoom(vp.zoom * factor);
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      setViewport({ zoom, x: px - ((px - vp.x) * zoom) / vp.zoom, y: py - ((py - vp.y) * zoom) / vp.zoom });
    },
    [setViewport]
  );

  const zoomBy = (factor: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  };

  const fitToContent = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const bounds = contentBounds(docRef.current);
    if (!bounds) {
      setViewport({ x: el.clientWidth / 2, y: el.clientHeight / 2, zoom: 1 });
      return;
    }
    const pad = 60;
    const zoom = clampZoom(
      Math.min((el.clientWidth - pad * 2) / Math.max(bounds.width, 1), (el.clientHeight - pad * 2) / Math.max(bounds.height, 1), 1.5)
    );
    setViewport({
      zoom,
      x: (el.clientWidth - bounds.width * zoom) / 2 - bounds.x * zoom,
      y: (el.clientHeight - bounds.height * zoom) / 2 - bounds.y * zoom,
    });
  }, [setViewport]);

  const centerOn = (id: string) => {
    const el = containerRef.current;
    const node = docRef.current.nodes.find((n) => n.id === id);
    if (!el || !node) return;
    const zoom = viewportRef.current.zoom;
    setViewport({
      zoom,
      x: el.clientWidth / 2 - (node.x + node.width / 2) * zoom,
      y: el.clientHeight / 2 - (node.y + node.height / 2) * zoom,
    });
    setSelection({ kind: 'node', id });
  };

  // A brand-new map's saved viewport is {0,0,1}, which would put the world origin in the top-left
  // corner — center it instead. A map with content but a default viewport (e.g. one never opened
  // since being synced) gets fitted. Otherwise the user's own last pan/zoom is kept as-is.
  useLayoutEffect(() => {
    const vp = initialData.viewport;
    if (vp.x === 0 && vp.y === 0 && vp.zoom === 1) fitToContent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hitNode = (wx: number, wy: number, excludeId?: string): MindMapNode | null => {
    const nodes = docRef.current.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i].id !== excludeId && pointInRect(wx, wy, nodeRect(nodes[i]))) return nodes[i];
    }
    return null;
  };

  // Text nodes size their own height to their content (CSS height:auto), so the real rendered
  // height is measured back into the document after every render — edges, hit-testing, previews,
  // and fit-to-view all read node.height and need it to match what's on screen. A silent update
  // (no history entry): it's a consequence of a content change, not a change of its own.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let changed = false;
    const nodes = docRef.current.nodes.map((n) => {
      if (!isAutoHeight(n)) return n;
      const nodeEl = el.querySelector<HTMLElement>(`[data-node-id="${n.id}"]`);
      if (!nodeEl) return n;
      const h = nodeEl.offsetHeight;
      if (Math.abs(h - n.height) <= 1) return n;
      changed = true;
      return { ...n, height: h };
    });
    if (changed) {
      applyDoc({ ...docRef.current, nodes });
      emit(false);
    }
  });

  // The measuring effect above only runs on a React render — but an auto-height card's real
  // height also changes on its own when its preview image finishes loading (no render involved),
  // which left edges, the selection outline, and hit-testing sized for the card *without* its
  // image. A ResizeObserver on every auto-height node turns any such size change into a re-render
  // (and so a re-measure).
  const [, setMeasureTick] = useState(0);
  const resizeObserver = useRef<ResizeObserver | null>(null);
  const observedNodes = useRef(new Set<Element>());
  useEffect(() => {
    resizeObserver.current = new ResizeObserver(() => setMeasureTick((t) => t + 1));
    // A fresh observer watches nothing yet (StrictMode's dev-only remount creates a second one).
    observedNodes.current = new Set();
    return () => resizeObserver.current?.disconnect();
  }, []);
  useEffect(() => {
    const el = containerRef.current;
    const ro = resizeObserver.current;
    if (!el || !ro) return;
    const current = new Set<Element>(el.querySelectorAll('[data-autoheight]'));
    for (const node of current) if (!observedNodes.current.has(node)) ro.observe(node);
    for (const node of observedNodes.current) if (!current.has(node)) ro.unobserve(node);
    observedNodes.current = current;
  });

  // --- element operations ----------------------------------------------------------------------

  const updateNode = (id: string, patch: Partial<MindMapNode>) =>
    commit({ ...docRef.current, nodes: docRef.current.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });

  const addNode = (node: MindMapNode, opts?: { connectFrom?: string; edit?: boolean }) => {
    const before = docRef.current;
    const edges = opts?.connectFrom
      ? [...before.edges, { id: newId(), from: opts.connectFrom, to: node.id, color: 'default' as MindMapColor }]
      : before.edges;
    commit({ ...before, nodes: [...before.nodes, node], edges });
    setSelection({ kind: 'node', id: node.id });
    if (opts?.edit) {
      justCreated.current = { id: node.id, before };
      setEditingId(node.id);
    }
    return node;
  };

  const createTextNode = (cx: number, cy: number, opts?: { text?: string; connectFrom?: string; edit?: boolean }) =>
    addNode(
      {
        id: newId(),
        type: 'text',
        x: cx - DEFAULT_TEXT_WIDTH / 2,
        y: cy - 22,
        width: DEFAULT_TEXT_WIDTH,
        height: 44,
        text: opts?.text ?? '',
        color: 'default',
        shape: 'rounded',
        fontSize: 'md',
      },
      { connectFrom: opts?.connectFrom, edit: opts?.edit !== false }
    );

  const createShapeNode = (kind: MindMapShapeKind) => {
    const c = viewportCenterWorld();
    const [w, h] = SHAPE_DEFAULT_SIZE[kind];
    setTool('select');
    addNode({ id: newId(), type: 'shape', shapeKind: kind, x: c.x - w / 2, y: c.y - h / 2, width: w, height: h, text: '', color: 'default', fontSize: 'md' });
  };

  const createEmojiNode = (emoji: string) => {
    const c = viewportCenterWorld();
    const s = DEFAULT_EMOJI_SIZE;
    setTool('select');
    addNode({ id: newId(), type: 'emoji', text: emoji, x: c.x - s / 2, y: c.y - s / 2, width: s, height: s, color: 'default' });
  };

  /** Viewport center, nudged a little further for each card added in a row from the insert
   * dialog, so a batch doesn't stack exactly on top of itself. */
  const staggeredCenter = () => {
    const c = viewportCenterWorld();
    const i = insertCount.current++ % 8;
    return { x: c.x + i * 28, y: c.y + i * 28 };
  };

  const createRefNode = (ref: PickedRef) => {
    const at = staggeredCenter();
    setTool('select');
    addNode({
      id: newId(),
      type: 'ref',
      refType: ref.refType,
      refId: ref.refId,
      refParentId: ref.refParentId,
      url: ref.url,
      text: ref.title,
      subtitle: ref.subtitle,
      x: at.x - DEFAULT_CARD_WIDTH / 2,
      y: at.y - 40,
      width: DEFAULT_CARD_WIDTH,
      height: 80,
      color: 'default',
    });
  };

  /** A web link card. With a preview already in hand (the insert dialog fetched it live) it's
   * placed complete; otherwise (pasted/dropped URL) it appears immediately and the preview is
   * patched in when it lands — silently, as part of the same creation for undo purposes. */
  const createLinkNode = (url: string, at: { x: number; y: number }, preview?: LinkPreview) => {
    setTool('select');
    const node = addNode({
      id: newId(),
      type: 'link',
      url,
      text: preview?.title ?? '',
      src: preview?.image ?? undefined,
      favicon: preview?.favicon ?? null,
      x: at.x - DEFAULT_CARD_WIDTH / 2,
      y: at.y - 60,
      width: DEFAULT_CARD_WIDTH,
      height: 120,
      color: 'default',
    });
    if (preview) return;
    setPendingLinkIds((prev) => new Set(prev).add(node.id));
    void fetchLinkPreview(url).then((p) => {
      setPendingLinkIds((prev) => {
        const next = new Set(prev);
        next.delete(node.id);
        return next;
      });
      if (!p) return;
      const d = docRef.current;
      if (!d.nodes.some((n) => n.id === node.id)) return; // undone/deleted meanwhile
      applyDoc({
        ...d,
        nodes: d.nodes.map((n) =>
          n.id === node.id ? { ...n, text: n.text || p.title || '', src: n.src ?? p.image ?? undefined, favicon: n.favicon ?? p.favicon } : n
        ),
      });
      emit(true);
    });
  };

  /** Opens what a card points at: a link in the browser, a ref via the screen's own navigation. */
  const openNode = async (node: MindMapNode) => {
    if (node.type === 'link' && node.url) {
      await getApi().system.openExternal(node.url);
      return;
    }
    if (node.type === 'ref') {
      const resolved = resolveRef(node, refData);
      if (resolved.missing) {
        setNotice('That item no longer exists — this card is just its saved copy.');
        return;
      }
      if (resolved.unavailableHere) {
        setNotice(resolved.unavailableHere);
        return;
      }
      const error = await onOpenReference?.(node);
      if (error) setNotice(error);
    }
  };

  const addImageNodes = async (files: Blob[], at: { x: number; y: number }) => {
    setNotice(null);
    let offset = 0;
    for (const file of files) {
      try {
        const img = await prepareImage(file);
        addNode({
          id: newId(),
          type: 'image',
          x: at.x - img.width / 2 + offset,
          y: at.y - img.height / 2 + offset,
          width: img.width,
          height: img.height,
          src: img.src,
          color: 'default',
        });
        offset += 24;
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Could not add that image.');
      }
    }
  };

  const addChildNode = (parentId: string) => {
    const parent = docRef.current.nodes.find((n) => n.id === parentId);
    if (!parent) return;
    const siblings = docRef.current.edges.filter((e) => e.from === parentId).length;
    // Fan successive children out downward so they don't land exactly on top of each other.
    const cy = parent.y + parent.height / 2 + siblings * 64 - (siblings > 0 ? 32 : 0);
    createTextNode(parent.x + parent.width + 80 + DEFAULT_TEXT_WIDTH / 2, cy, { connectFrom: parentId });
  };

  const duplicateNode = (id: string) => {
    const source = docRef.current.nodes.find((n) => n.id === id);
    if (!source) return;
    const copy: MindMapNode = { ...source, id: newId(), x: source.x + 24, y: source.y + 24 };
    commit({ ...docRef.current, nodes: [...docRef.current.nodes, copy] });
    setSelection({ kind: 'node', id: copy.id });
  };

  const bringToFront = (id: string) => {
    const node = docRef.current.nodes.find((n) => n.id === id);
    if (!node) return;
    commit({ ...docRef.current, nodes: [...docRef.current.nodes.filter((n) => n.id !== id), node] });
  };

  const sendToBack = (id: string) => {
    const node = docRef.current.nodes.find((n) => n.id === id);
    if (!node) return;
    commit({ ...docRef.current, nodes: [node, ...docRef.current.nodes.filter((n) => n.id !== id)] });
  };

  const deleteNode = (id: string) => {
    commit(removeNodeFrom(docRef.current, id));
    setSelection(null);
    setEditingId(null);
  };

  const deleteSelection = () => {
    if (multiSelection.size > 0) {
      const ids = multiSelection;
      commit({
        ...docRef.current,
        nodes: docRef.current.nodes.filter((n) => !ids.has(n.id)),
        edges: docRef.current.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to)),
      });
      setMultiSelection(new Set());
      return;
    }
    if (!selection) return;
    const d = docRef.current;
    if (selection.kind === 'node') return deleteNode(selection.id);
    if (selection.kind === 'edge') commit({ ...d, edges: d.edges.filter((e) => e.id !== selection.id) });
    else {
      draftIds.current.delete(selection.id);
      setDraftCount(draftIds.current.size);
      commit({ ...d, strokes: d.strokes.filter((s) => s.id !== selection.id) });
    }
    setSelection(null);
  };

  const setSelectionColor = (color: MindMapColor) => {
    if (!selection) return;
    const d = docRef.current;
    if (selection.kind === 'node') {
      const node = d.nodes.find((n) => n.id === selection.id);
      // A drawing has no fill of its own — its color *is* its strokes' color, so recolor them all.
      if (node?.type === 'drawing') updateNode(node.id, { color, strokes: (node.strokes ?? []).map((s) => ({ ...s, color })) });
      else updateNode(selection.id, { color });
    } else if (selection.kind === 'edge') commit({ ...d, edges: d.edges.map((e) => (e.id === selection.id ? { ...e, color } : e)) });
    else commit({ ...d, strokes: d.strokes.map((s) => (s.id === selection.id ? { ...s, color } : s)) });
  };

  const setMultiSelectionColor = (color: MindMapColor) => {
    if (multiSelection.size === 0) return;
    const ids = multiSelection;
    commit({
      ...docRef.current,
      nodes: docRef.current.nodes.map((n) =>
        ids.has(n.id) ? { ...n, color, ...(n.type === 'drawing' ? { strokes: (n.strokes ?? []).map((s) => ({ ...s, color })) } : {}) } : n
      ),
    });
  };

  const arrange = () => {
    const only = multiSelection.size > 1 ? multiSelection : undefined;
    commit({ ...docRef.current, nodes: arrangeNodes(docRef.current.nodes, docRef.current.edges, only) });
    // After the new positions have been drawn and measured.
    if (!only) requestAnimationFrame(fitToContent);
  };

  /** Turns ideas into real goals or tasks. Each keeps its place and connections, as a live card. A
   * task connected to a goal or milestone card goes under it. */
  const makeReal = async (kind: 'goal' | 'task', ids: string[]) => {
    let made = 0;
    let lastTitle = '';
    for (const id of ids) {
      const d = docRef.current;
      const node = d.nodes.find((n) => n.id === id);
      const title = plainFirstLine(node?.text).trim();
      if (!node || !isLabelled(node) || !title) continue;
      const rest = (node.text ?? '').trim().split('\n').slice(1).join('\n').trim();
      const details = [rest, node.notes?.trim()].filter(Boolean).join('\n\n') || null;
      let ref: Partial<MindMapNode>;
      if (kind === 'goal') {
        const goal = await useGoalsStore.getState().addGoal({ title, description: details, type: 'long-term' });
        ref = { refType: 'goal', refId: goal.id };
      } else {
        const linked = d.edges
          .filter((e) => e.from === id || e.to === id)
          .map((e) => d.nodes.find((n) => n.id === (e.from === id ? e.to : e.from)));
        const milestone = linked.find((n) => n?.refType === 'milestone');
        const goal = linked.find((n) => n?.refType === 'goal');
        const task = await useTasksStore.getState().addTask({
          title,
          notes: details,
          priority: 'medium',
          linkedGoalId: milestone?.refParentId ?? goal?.refId ?? null,
          linkedMilestoneId: milestone?.refId ?? null,
        });
        ref = { refType: 'task', refId: task.id };
      }
      updateNode(id, { type: 'ref', text: title, shape: undefined, shapeKind: undefined, fixedHeight: false, width: Math.max(node.width, DEFAULT_CARD_WIDTH), ...ref });
      made++;
      lastTitle = title;
    }
    if (made > 0) showToast(made === 1 ? `Added the ${kind} “${lastTitle}”.` : `Added ${made} ${kind}s.`);
  };

  const toggleEdgeArrow = (id: string, end: 'start' | 'end') => {
    const key = end === 'start' ? 'arrowStart' : 'arrowEnd';
    const d = docRef.current;
    commit({ ...d, edges: d.edges.map((e) => (e.id === id ? { ...e, [key]: !e[key] } : e)) });
  };

  const finishEditing = (id: string, text: string) => {
    setEditingId(null);
    // Enter/Esc blur the textarea to nowhere (document.body) — hand focus back to the canvas so
    // Tab/Delete/tool shortcuts keep working without an extra click. Left alone if focus already
    // moved somewhere deliberate (a toolbar button, the title field).
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) containerRef.current?.focus({ preventScroll: true });
    });
    const created = justCreated.current;
    justCreated.current = null;
    const node = docRef.current.nodes.find((n) => n.id === id);
    if (!node) return;
    if (!text.trim() && created?.id === id && node.type === 'text') {
      // Created and abandoned without typing anything — roll the creation back entirely.
      if (past.current[past.current.length - 1] === created.before) past.current.pop();
      applyDoc(created.before);
      setSelection(null);
      bumpHistory();
      emit(true);
      return;
    }
    if (text !== (node.text ?? '')) updateNode(id, { text });
  };

  // --- pen sessions: loose strokes → one drawing object -------------------------------------------

  /** Groups every stroke drawn this pen session into a single `drawing` node, with strokes stored
   * relative to its own top-left so the node's x/y/width/height move and scale the whole sketch. */
  const finalizeDraft = () => {
    const ids = draftIds.current;
    const reopened = reopenedDrawing.current;
    draftIds.current = new Set();
    reopenedDrawing.current = null;
    setDraftCount(0);
    if (ids.size === 0) return;
    const d = docRef.current;
    const strokes = d.strokes.filter((s) => ids.has(s.id));
    if (strokes.length === 0) return;
    const b = contentBounds({ nodes: [], strokes });
    if (!b) return;
    const width = Math.max(b.width, 1);
    const height = Math.max(b.height, 1);
    const node: MindMapNode = {
      ...(reopened ?? { color: 'default' as MindMapColor }),
      id: reopened?.id ?? newId(),
      type: 'drawing',
      x: b.x,
      y: b.y,
      width,
      height,
      drawingWidth: width,
      drawingHeight: height,
      strokes: strokes.map((s) => ({ ...s, points: s.points.map((v, i) => (i % 2 === 0 ? v - b.x : v - b.y)) })),
    };
    commit({ ...d, strokes: d.strokes.filter((s) => !ids.has(s.id)), nodes: [...d.nodes, node] });
    setSelection({ kind: 'node', id: node.id });
  };

  /** Ungroups a drawing back into loose pen strokes (at its current on-canvas size) and switches to
   * the pen, so more can be drawn onto it — finishing regroups it under the same id. */
  const reopenDrawing = (id: string) => {
    finalizeDraft();
    const d = docRef.current;
    const node = d.nodes.find((n) => n.id === id);
    if (!node || node.type !== 'drawing') return;
    const sx = node.width / (node.drawingWidth || node.width || 1);
    const sy = node.height / (node.drawingHeight || node.height || 1);
    const strokes: MindMapStroke[] = (node.strokes ?? []).map((s) => ({
      ...s,
      id: newId(),
      width: s.width * ((sx + sy) / 2),
      points: s.points.map((v, i) => (i % 2 === 0 ? node.x + v * sx : node.y + v * sy)),
    }));
    // Edges pointing at this node are kept as-is: they reattach when it's regrouped under the same id.
    commit({ ...d, nodes: d.nodes.filter((n) => n.id !== id), strokes: [...d.strokes, ...strokes] });
    const { strokes: _drop, ...rest } = node;
    reopenedDrawing.current = rest;
    draftIds.current = new Set(strokes.map((s) => s.id));
    setDraftCount(strokes.length);
    setSelection(null);
    setDetailsId(null);
    setToolState('pen');
  };

  const setTool = (next: Tool) => {
    if (tool === 'pen' && next !== 'pen') finalizeDraft();
    setToolState(next);
    setPanel(null);
  };

  // Closing the map (or navigating away) mid-drawing used to leave that session's strokes as loose
  // lines forever. A *layout* effect cleanup, deliberately: React runs layout-effect teardown during
  // the unmount's commit, before any passive-effect cleanup — so this regroups the drawing and
  // reports it through onChange *before* useMindMapAutosave's own unmount flush (a passive effect
  // in the parent) writes the map out.
  const finalizeDraftRef = useRef(finalizeDraft);
  finalizeDraftRef.current = finalizeDraft;
  useLayoutEffect(() => () => finalizeDraftRef.current(), []);

  const eraseAt = (wx: number, wy: number) => {
    const radius = 10 / viewportRef.current.zoom;
    const d = docRef.current;
    let changed = false;

    const strokes = d.strokes.filter((s) => !pointNearStroke(wx, wy, s.points, radius + s.width / 2));
    if (strokes.length !== d.strokes.length) changed = true;

    // Erasing inside a grouped drawing: map the eraser into the drawing's own native coordinates.
    const removedNodeIds = new Set<string>();
    const nodes: MindMapNode[] = [];
    for (const n of d.nodes) {
      if (n.type !== 'drawing' || !n.strokes?.length || !pointInRect(wx, wy, { x: n.x - radius, y: n.y - radius, width: n.width + radius * 2, height: n.height + radius * 2 })) {
        nodes.push(n);
        continue;
      }
      const sx = n.width / (n.drawingWidth || n.width || 1);
      const sy = n.height / (n.drawingHeight || n.height || 1);
      const lx = (wx - n.x) / sx;
      const ly = (wy - n.y) / sy;
      const r = radius / Math.min(sx, sy);
      const keep = n.strokes.filter((s) => !pointNearStroke(lx, ly, s.points, r + s.width / 2));
      if (keep.length === n.strokes.length) {
        nodes.push(n);
      } else {
        changed = true;
        if (keep.length) nodes.push({ ...n, strokes: keep });
        else removedNodeIds.add(n.id);
      }
    }
    if (!changed) return;
    const edges = removedNodeIds.size ? d.edges.filter((e) => !removedNodeIds.has(e.from) && !removedNodeIds.has(e.to)) : d.edges;
    applyDoc({ nodes, edges, strokes });
  };

  /** Read-only viewer taps: a link inside text, or a link/ref card, opens; an image, emoji,
   * drawing, or anything carrying notes/a link shows its details; a double-tap shows details for
   * anything. Plain text/shapes with nothing more to show just do nothing. */
  const handleReadOnlyTap = (tap: { nodeId: string | null; handle?: string; url?: string; doubleTap: boolean }) => {
    if (tap.url) {
      void getApi().system.openExternal(tap.url);
      return;
    }
    const node = tap.nodeId ? docRef.current.nodes.find((n) => n.id === tap.nodeId) : null;
    if (!node) return;
    if (tap.handle === 'details' || tap.doubleTap) {
      setDetailsId(node.id);
      return;
    }
    if (isCard(node)) {
      void openNode(node);
      return;
    }
    if (node.type === 'image' || node.type === 'emoji' || node.type === 'drawing' || node.notes || node.link) setDetailsId(node.id);
  };

  // --- pointer handling ------------------------------------------------------------------------

  const endInteractionForPinch = () => {
    const current = interaction.current;
    if (current?.kind === 'drag-node' || current?.kind === 'resize-node' || current?.kind === 'erase') endTransient();
    setLiveStroke(null);
    setLiveConnect(null);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest('[data-ui]') || target.closest('textarea')) return;
    const container = containerRef.current!;
    // preventDefault stops the compatibility mousedown that would otherwise move focus on its own
    // *after* this handler — on a touch tap that lands after a freshly-created node's textarea has
    // focused itself, blurring it straight back out (which reads as "empty" and rolls the node back).
    // Focus is managed explicitly instead.
    e.preventDefault();
    container.focus({ preventScroll: true });
    setPanel(null);

    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    container.setPointerCapture(e.pointerId);

    if (pointers.current.size === 2) {
      endInteractionForPinch();
      const [a, b] = [...pointers.current.values()];
      const mid = toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
      interaction.current = {
        kind: 'pinch',
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startZoom: viewportRef.current.zoom,
        worldX: mid.x,
        worldY: mid.y,
      };
      return;
    }
    if (pointers.current.size > 2) return;

    const world = toWorld(e.clientX, e.clientY);
    const nodeEl = target.closest('[data-node-id]') as HTMLElement | null;
    const handleEl = target.closest('[data-handle]') as HTMLElement | null;
    const edgeEl = target.closest('[data-edge-id]') as HTMLElement | null;
    const strokeEl = target.closest('[data-stroke-id]') as HTMLElement | null;
    const nodeId = nodeEl?.dataset.nodeId ?? null;

    // Double-tap detection done by hand rather than via dblclick, which isn't reliably synthesized
    // from touch in an Android WebView — this way desktop and mobile behave identically.
    const now = Date.now();
    const tapTarget = nodeId ?? 'canvas';
    const last = lastTap.current;
    const isDoubleTap =
      !!last && now - last.time < DOUBLE_TAP_MS && last.target === tapTarget && Math.hypot(last.x - e.clientX, last.y - e.clientY) < 12;
    lastTap.current = isDoubleTap ? null : { time: now, x: e.clientX, y: e.clientY, target: tapTarget };

    const startPan = () => {
      interaction.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, origin: viewportRef.current };
    };

    const url = (target.closest('[data-url]') as HTMLElement | null)?.dataset.url;

    // Read-only viewer: every press starts a pan; one that ends without moving counts as a tap and
    // is resolved in onPointerUp (open a link/card, or show an object's details).
    if (readOnly) {
      interaction.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origin: viewportRef.current,
        tap: { nodeId, handle: handleEl?.dataset.handle, url, doubleTap: isDoubleTap },
      };
      return;
    }

    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceHeld.current) {
      startPan();
      return;
    }

    if (tool === 'pen') {
      liveStrokeRef.current = [world.x, world.y];
      setLiveStroke(liveStrokeRef.current);
      interaction.current = { kind: 'draw' };
      return;
    }

    if (tool === 'eraser') {
      beginTransient();
      interaction.current = { kind: 'erase' };
      eraseAt(world.x, world.y);
      return;
    }

    if (tool === 'connect') {
      if (nodeId) {
        interaction.current = { kind: 'connect', fromId: nodeId, viaHandle: false };
        setLiveConnect({ fromId: nodeId, x: world.x, y: world.y });
      } else {
        startPan();
      }
      return;
    }

    if (tool === 'text') {
      const node = nodeId ? docRef.current.nodes.find((n) => n.id === nodeId) : null;
      if (isLabelled(node)) {
        setSelection({ kind: 'node', id: node!.id });
        setEditingId(node!.id);
      } else if (!node) {
        createTextNode(world.x, world.y);
      }
      return;
    }

    // tool === 'select'
    if (url && editingId !== nodeId) {
      // A [link](url) or bare URL inside a text idea — open it, the same as a link card.
      void getApi().system.openExternal(url);
      return;
    }
    if (handleEl && nodeId) {
      const kind = handleEl.dataset.handle;
      if (kind === 'details') {
        setSelection({ kind: 'node', id: nodeId });
        setDetailsId(nodeId);
      } else if (kind === 'open') {
        const node = docRef.current.nodes.find((n) => n.id === nodeId);
        if (node) void openNode(node);
      } else if (kind === 'connect') {
        interaction.current = { kind: 'connect', fromId: nodeId, viaHandle: true };
        setLiveConnect({ fromId: nodeId, x: world.x, y: world.y });
      } else {
        const node = docRef.current.nodes.find((n) => n.id === nodeId)!;
        beginTransient();
        interaction.current = {
          kind: 'resize-node',
          id: nodeId,
          startX: world.x,
          startY: world.y,
          startWidth: node.width,
          startHeight: node.height,
          mode: resizeModeFor(node),
        };
      }
      return;
    }

    if (nodeId) {
      const node = docRef.current.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      if (isDoubleTap) {
        setSelection({ kind: 'node', id: nodeId });
        setMultiSelection(new Set());
        // Double-click: edit a label in place, reopen a drawing for more drawing, or open the
        // details popup for anything without inline-editable content (images, emojis, cards).
        if (isLabelled(node)) setEditingId(nodeId);
        else if (node.type === 'drawing') reopenDrawing(nodeId);
        else setDetailsId(nodeId);
        return;
      }
      if (editingId === nodeId) return;
      beginTransient();
      // Pressing down on a node that's already part of the current marquee selection moves the
      // whole group together; pressing any other node (in or out of a selection) replaces the
      // selection with just that one, same as every other single-click-to-select case here.
      if (multiSelection.size > 1 && multiSelection.has(nodeId)) {
        interaction.current = {
          kind: 'drag-group',
          startWorldX: world.x,
          startWorldY: world.y,
          starts: new Map([...multiSelection].map((id) => {
            const n = docRef.current.nodes.find((n2) => n2.id === id)!;
            return [id, { x: n.x, y: n.y }];
          })),
        };
        return;
      }
      setSelection({ kind: 'node', id: nodeId });
      setMultiSelection(new Set());
      interaction.current = { kind: 'drag-node', id: nodeId, offsetX: world.x - node.x, offsetY: world.y - node.y };
      return;
    }

    if (edgeEl) {
      setSelection({ kind: 'edge', id: edgeEl.dataset.edgeId! });
      setMultiSelection(new Set());
      return;
    }
    if (strokeEl) {
      setSelection({ kind: 'stroke', id: strokeEl.dataset.strokeId! });
      setMultiSelection(new Set());
      return;
    }

    setSelection(null);
    setMultiSelection(new Set());
    if (isDoubleTap) {
      createTextNode(world.x, world.y);
      return;
    }
    // Empty canvas: a rubber-band multi-select, not a pan — panning stays available via the
    // space/middle-click/Pan-tool branch earlier in this function, same as every other
    // marquee-capable editor (Figma, draw.io) reserves plain left-drag for selection.
    interaction.current = { kind: 'marquee', startX: world.x, startY: world.y };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const current = interaction.current;
    if (!current) return;

    if (current.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const zoom = clampZoom((current.startZoom * Math.hypot(a.x - b.x, a.y - b.y)) / current.startDist);
      const rect = containerRef.current!.getBoundingClientRect();
      const midX = (a.x + b.x) / 2 - rect.left;
      const midY = (a.y + b.y) / 2 - rect.top;
      // Keep the world point that started under the fingers' midpoint under it — zoom and pan in one.
      setViewport({ zoom, x: midX - current.worldX * zoom, y: midY - current.worldY * zoom });
      return;
    }

    if (current.kind === 'pan') {
      setViewport({
        ...current.origin,
        x: current.origin.x + (e.clientX - current.startX),
        y: current.origin.y + (e.clientY - current.startY),
      });
      return;
    }

    const world = toWorld(e.clientX, e.clientY);
    const d = docRef.current;

    switch (current.kind) {
      case 'drag-node':
        applyDoc({
          ...d,
          nodes: d.nodes.map((n) => (n.id === current.id ? { ...n, x: world.x - current.offsetX, y: world.y - current.offsetY } : n)),
        });
        break;
      case 'drag-group': {
        const dx = world.x - current.startWorldX;
        const dy = world.y - current.startWorldY;
        applyDoc({
          ...d,
          nodes: d.nodes.map((n) => {
            const start = current.starts.get(n.id);
            return start ? { ...n, x: start.x + dx, y: start.y + dy } : n;
          }),
        });
        break;
      }
      case 'marquee': {
        const x = Math.min(current.startX, world.x);
        const y = Math.min(current.startY, world.y);
        setMarqueeRect({ x, y, width: Math.abs(world.x - current.startX), height: Math.abs(world.y - current.startY) });
        break;
      }
      case 'resize-node': {
        const dx = world.x - current.startX;
        const dy = world.y - current.startY;
        const target = d.nodes.find((n) => n.id === current.id);
        const card = isCard(target);
        const width = Math.max(current.mode === 'width' || card ? 120 : 24, current.startWidth + dx);
        const height =
          current.mode === 'free'
            ? Math.max(card ? 48 : 24, current.startHeight + dy)
            : current.mode === 'aspect'
              ? (width * current.startHeight) / Math.max(current.startWidth, 1)
              : undefined;
        // A card stops following its content's height the moment its height is set by hand.
        const heightChanged = card && height !== undefined && Math.abs(height - current.startHeight) > 1;
        applyDoc({
          ...d,
          nodes: d.nodes.map((n) =>
            n.id === current.id
              ? { ...n, width, ...(height !== undefined && (!card || heightChanged || n.fixedHeight) ? { height, fixedHeight: card ? true : n.fixedHeight } : {}) }
              : n
          ),
        });
        break;
      }
      case 'draw': {
        const pts = liveStrokeRef.current;
        const lx = pts[pts.length - 2];
        const ly = pts[pts.length - 1];
        if (Math.hypot(world.x - lx, world.y - ly) * viewportRef.current.zoom >= 2) {
          liveStrokeRef.current = [...pts, world.x, world.y];
          setLiveStroke(liveStrokeRef.current);
        }
        break;
      }
      case 'connect':
        setLiveConnect({ fromId: current.fromId, x: world.x, y: world.y });
        break;
      case 'erase':
        eraseAt(world.x, world.y);
        break;
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const current = interaction.current;

    if (current?.kind === 'pinch') {
      // Lifting one of two fingers ends the pinch; the remaining finger does nothing until lifted.
      if (pointers.current.size === 0) interaction.current = null;
      return;
    }
    interaction.current = null;
    if (!current) return;

    if (current.kind === 'pan' && current.tap && Math.hypot(e.clientX - current.startX, e.clientY - current.startY) < 8) {
      handleReadOnlyTap(current.tap);
      return;
    }

    const world = toWorld(e.clientX, e.clientY);

    switch (current.kind) {
      case 'drag-node':
      case 'drag-group':
      case 'resize-node':
      case 'erase':
        endTransient();
        break;
      case 'marquee': {
        const rect = marqueeRect;
        setMarqueeRect(null);
        // A drag too small to have been intentional (world-space size scaled back to screen
        // pixels) is just a click on empty canvas — deselect, same as before marquee existed.
        if (!rect || (rect.width * viewportRef.current.zoom < 4 && rect.height * viewportRef.current.zoom < 4)) {
          setSelection(null);
          setMultiSelection(new Set());
          break;
        }
        const matched = docRef.current.nodes.filter((n) => rectsIntersect(rect, nodeRect(n)));
        if (matched.length === 0) {
          setSelection(null);
          setMultiSelection(new Set());
        } else if (matched.length === 1) {
          setSelection({ kind: 'node', id: matched[0].id });
          setMultiSelection(new Set());
        } else {
          setSelection(null);
          setMultiSelection(new Set(matched.map((n) => n.id)));
        }
        break;
      }
      case 'draw': {
        let points = liveStrokeRef.current;
        if (points.length === 2) points = [...points, points[0] + 0.01, points[1]];
        const stroke: MindMapStroke = { id: newId(), points, color: penColor, width: penWidth };
        commit({ ...docRef.current, strokes: [...docRef.current.strokes, stroke] });
        draftIds.current.add(stroke.id);
        setDraftCount(draftIds.current.size);
        liveStrokeRef.current = [];
        setLiveStroke(null);
        break;
      }
      case 'connect': {
        setLiveConnect(null);
        const target = hitNode(world.x, world.y, current.fromId);
        const d = docRef.current;
        if (target) {
          const exists = d.edges.some(
            (ed) => (ed.from === current.fromId && ed.to === target.id) || (ed.from === target.id && ed.to === current.fromId)
          );
          if (!exists) {
            const edge: MindMapEdge = { id: newId(), from: current.fromId, to: target.id, color: 'default' };
            commit({ ...d, edges: [...d.edges, edge] });
          }
        } else if (current.viaHandle) {
          // Dragging the "+" handle out onto empty canvas grows a new connected idea right there —
          // the fastest way to branch a mind map. A plain tap on the handle adds one to the right.
          const from = d.nodes.find((n) => n.id === current.fromId);
          const dragged = from && Math.hypot(world.x - (from.x + from.width), world.y - (from.y + from.height / 2)) > 30;
          if (dragged) createTextNode(world.x, world.y, { connectFrom: current.fromId });
          else addChildNode(current.fromId);
        }
        break;
      }
    }
  };

  // Wheel: plain scroll pans (vertically, or horizontally too for a trackpad's real two-finger
  // horizontal swipe), Shift+scroll pans horizontally, Ctrl+scroll zooms at normal speed (also how
  // trackpad pinch arrives — Chromium synthesizes pinch as ctrl+wheel, which is why zoom stays on
  // Ctrl rather than plain scroll), Alt+scroll zooms at a slower, finer step for precise framing.
  // A native non-passive listener, since React's onWheel is passive and preventDefault() there
  // can't stop Electron's own ctrl+wheel page zoom from kicking in too.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('[data-ui]')) return;
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.altKey) {
        // Alt is the fine-grained version — a mouse wheel notch is deltaY ±100 in one shot (unlike
        // a trackpad pinch's many small deltas, which the original 0.01 coefficient was tuned
        // for), so Ctrl zoomed ~2.7x per single notch before this was lowered; Alt steps even
        // smaller for small, precise adjustments.
        const sensitivity = e.altKey ? 0.0006 : 0.0025;
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * scale * sensitivity));
        return;
      }
      const vp = viewportRef.current;
      if (e.shiftKey) {
        // Most mice report the scroll amount via deltaY even with Shift held (it's just a
        // modifier on the same vertical wheel) — a trackpad's real horizontal delta wins if present.
        setViewport({ ...vp, x: vp.x - (e.deltaX || e.deltaY) * scale });
      } else {
        setViewport({ ...vp, x: vp.x - e.deltaX * scale, y: vp.y - e.deltaY * scale });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, setViewport]);

  // --- keyboard, paste, drop -------------------------------------------------------------------

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('textarea, input, [data-ui]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (readOnly) {
      if (!mod && (key === 'f' || key === '0')) fitToContent();
      return;
    }
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && key === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && key === 'd' && selection?.kind === 'node') {
      e.preventDefault();
      duplicateNode(selection.id);
      return;
    }
    if (key === ' ') {
      spaceHeld.current = true;
      e.preventDefault();
      return;
    }
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (key === 'escape') {
      setPanel(null);
      if (tool === 'pen') finalizeDraft();
      else {
        setSelection(null);
        setMultiSelection(new Set());
      }
      setToolState('select');
      return;
    }
    if (selection?.kind === 'node' && key.startsWith('arrow')) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const node = docRef.current.nodes.find((n) => n.id === selection.id);
      if (!node) return;
      const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
      const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
      updateNode(node.id, { x: node.x + dx, y: node.y + dy });
      return;
    }
    if (key === 'tab' && selection?.kind === 'node') {
      e.preventDefault();
      addChildNode(selection.id);
      return;
    }
    if (key === 'enter' && selection?.kind === 'node') {
      const node = docRef.current.nodes.find((n) => n.id === selection.id);
      e.preventDefault();
      if (isLabelled(node)) setEditingId(node!.id);
      else if (node) setDetailsId(node.id);
      return;
    }
    if (mod) return;
    if (key === 'd' && selection?.kind === 'node') {
      setDetailsId(selection.id);
      return;
    }
    const match = TOOLS.find((t) => t.key.toLowerCase() === key);
    if (match) setTool(match.id);
    else if (key === 'i') fileInputRef.current?.click();
    else if (key === 's') setPanel((p) => (p === 'shapes' ? null : 'shapes'));
    else if (key === 'm') setPanel((p) => (p === 'emoji' ? null : 'emoji'));
    else if (key === 'l') setInsertOpen(true);
    else if (key === '0' || key === 'f') fitToContent();
  };

  const onKeyUp = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') spaceHeld.current = false;
  };

  const onPaste = (e: ReactClipboardEvent<HTMLDivElement>) => {
    if (readOnly || editingId || (e.target as Element).closest('textarea, input, [data-ui]')) return;
    const images = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (images.length) {
      e.preventDefault();
      void addImageNodes(images, viewportCenterWorld());
      return;
    }
    const text = e.clipboardData.getData('text/plain').trim();
    if (text) {
      e.preventDefault();
      const c = viewportCenterWorld();
      const url = asStandaloneUrl(text);
      if (url) createLinkNode(url, c);
      else createTextNode(c.x, c.y, { text, edit: false });
    }
  };

  const onDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    // Without this, Electron's default for a file dropped onto the window is to navigate to it.
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (readOnly) return;
    const at = toWorld(e.clientX, e.clientY);
    const images = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (images.length) {
      void addImageNodes(images, at);
      return;
    }
    const text = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).trim();
    if (!text) return;
    const url = asStandaloneUrl(text.split('\n')[0]);
    if (url) createLinkNode(url, at);
    else createTextNode(at.x, at.y, { text, edit: false });
  };

  // --- render ----------------------------------------------------------------------------------

  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
  const selectedNode = selection?.kind === 'node' ? nodeById.get(selection.id) ?? null : null;
  const selectedEdge = selection?.kind === 'edge' ? doc.edges.find((e) => e.id === selection.id) ?? null : null;
  const selectedColor: MindMapColor | null = selectedNode
    ? selectedNode.color
    : selectedEdge
      ? selectedEdge.color
      : selection?.kind === 'stroke'
        ? doc.strokes.find((s) => s.id === selection.id)?.color ?? null
        : null;
  const detailsNode = detailsId ? nodeById.get(detailsId) ?? null : null;
  const isEmpty = doc.nodes.length === 0 && doc.strokes.length === 0;
  const liveFrom = liveConnect ? nodeById.get(liveConnect.fromId) : undefined;
  const z = viewport.zoom;
  const showSelectionBar = !readOnly && (!!selection || multiSelection.size > 0) && !editingId && tool !== 'pen';

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onPaste={onPaste}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={clsx('relative touch-none select-none overflow-hidden bg-background outline-none', className)}
      style={{
        cursor: readOnly ? 'grab' : TOOL_CURSOR[tool],
        backgroundImage: 'radial-gradient(rgb(var(--color-border)) 1px, transparent 1px)',
        backgroundSize: `${24 * z}px ${24 * z}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      <div
        className="absolute left-0 top-0"
        style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${z})`, transformOrigin: '0 0' }}
      >
        {/* Oversized on purpose (±BIG world units) rather than a 0×0 overflow:visible box — hit-
            testing on SVG content outside its own viewport box isn't reliable, and connections/
            strokes need to be clickable anywhere on the canvas. pointer-events: none on the root
            so empty areas fall through to the container; each line opts back in below. */}
        <svg
          className="absolute overflow-visible"
          style={{ left: -BIG, top: -BIG, width: BIG * 2, height: BIG * 2, pointerEvents: 'none' }}
        >
          <g transform={`translate(${BIG} ${BIG})`}>
            {doc.edges.map((edge) => {
              const a = nodeById.get(edge.from);
              const b = nodeById.get(edge.to);
              if (!a || !b) return null;
              const d = edgePath(nodeRect(a), nodeRect(b));
              const selected = selectedEdge?.id === edge.id;
              return (
                <g key={edge.id} data-edge-id={edge.id} style={{ pointerEvents: tool === 'select' ? 'visibleStroke' : 'none' }}>
                  <path d={d} fill="none" stroke="transparent" strokeWidth={14 / z} />
                  {selected && <path d={d} fill="none" stroke="rgb(var(--color-primary))" strokeOpacity={0.35} strokeWidth={8 / z} />}
                  <path d={d} fill="none" stroke={strokeColor(edge.color)} strokeWidth={2} strokeLinecap="round" />
                  {edge.arrowStart && <path d={arrowHeadPath(nodeRect(a), nodeRect(b), 12, 'a')} fill={strokeColor(edge.color)} />}
                  {edge.arrowEnd && <path d={arrowHeadPath(nodeRect(a), nodeRect(b), 12, 'b')} fill={strokeColor(edge.color)} />}
                </g>
              );
            })}
            {doc.strokes.map((s) => {
              const d = strokePath(s.points);
              const selected = selection?.kind === 'stroke' && selection.id === s.id;
              return (
                <g key={s.id} data-stroke-id={s.id} style={{ pointerEvents: tool === 'select' ? 'visibleStroke' : 'none' }}>
                  <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(s.width, 12 / z)} strokeLinecap="round" />
                  {selected && (
                    <path
                      d={d}
                      fill="none"
                      stroke="rgb(var(--color-primary))"
                      strokeOpacity={0.35}
                      strokeWidth={s.width + 8 / z}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  <path d={d} fill="none" stroke={strokeColor(s.color)} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" />
                </g>
              );
            })}
            {liveStroke && (
              <path
                d={strokePath(liveStroke)}
                fill="none"
                stroke={strokeColor(penColor)}
                strokeWidth={penWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {liveConnect && liveFrom && (
              <path
                d={curveBetween(liveFrom.x + liveFrom.width / 2, liveFrom.y + liveFrom.height / 2, liveConnect.x, liveConnect.y)}
                fill="none"
                stroke="rgb(var(--color-primary))"
                strokeWidth={2}
                strokeDasharray={`${6 / z} ${4 / z}`}
              />
            )}
          </g>
        </svg>

        {doc.nodes.map((node) => (
          <MindMapNodeView
            key={node.id}
            node={node}
            zoom={z}
            selected={selectedNode?.id === node.id || multiSelection.has(node.id)}
            showHandles={tool === 'select' && selectedNode?.id === node.id && editingId !== node.id}
            editing={editingId === node.id}
            onFinishEditing={(text) => finishEditing(node.id, text)}
            resolved={node.type === 'ref' ? resolveRef(node, refData) : undefined}
            pending={pendingLinkIds.has(node.id)}
          />
        ))}

        {marqueeRect && (
          <div
            className="pointer-events-none absolute border border-primary bg-primary/10"
            style={{ left: marqueeRect.x, top: marqueeRect.y, width: marqueeRect.width, height: marqueeRect.height }}
          />
        )}
      </div>

      {isEmpty && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8 text-center">
          {readOnly ? (
            <p className="max-w-sm text-sm text-muted">This mind map is empty.</p>
          ) : (
            <p className="max-w-sm text-sm text-muted">
              Double-click anywhere to add an idea (Markdown works). Add shapes, emojis, and your goals, tasks, Library items and
              links from the toolbar, drop or paste images and text, press <b>P</b> to draw, and drag an object's <b>+</b> handle to
              branch out.
            </p>
          )}
        </div>
      )}

      {/* Main toolbar + pickers */}
      {!readOnly && (
      <div data-ui className="absolute left-2 right-2 top-2 flex flex-wrap items-start gap-1.5" style={{ cursor: 'default' }}>
        <div className="flex flex-wrap items-center gap-0.5 rounded-xl border border-border bg-surface/95 p-1 shadow-sm backdrop-blur">
          {TOOLS.map(({ id, label, key, icon: Icon }) => (
            <ToolButton key={id} active={tool === id} title={`${label} (${key})`} onClick={() => setTool(id)}>
              <Icon size={16} />
            </ToolButton>
          ))}
          <span className="mx-0.5 h-5 w-px bg-border" />
          <ToolButton active={panel === 'shapes'} title="Add a shape (S)" onClick={() => setPanel((p) => (p === 'shapes' ? null : 'shapes'))}>
            <Shapes size={16} />
          </ToolButton>
          <ToolButton active={panel === 'emoji'} title="Add an emoji (M)" onClick={() => setPanel((p) => (p === 'emoji' ? null : 'emoji'))}>
            <Smile size={16} />
          </ToolButton>
          <ToolButton title="Add image (I) — or drop/paste one" onClick={() => fileInputRef.current?.click()}>
            <ImagePlus size={16} />
          </ToolButton>
          <ToolButton
            active={insertOpen}
            title="Add from your app (L) — goals, milestones, tasks, Library, calendar, files, or a web link with preview"
            onClick={() => {
              setPanel(null);
              setInsertOpen(true);
            }}
          >
            <Network size={16} />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px bg-border" />
          <ToolButton title="Undo (Ctrl+Z)" disabled={past.current.length === 0} onClick={undo}>
            <Undo2 size={16} />
          </ToolButton>
          <ToolButton title="Redo (Ctrl+Y)" disabled={future.current.length === 0} onClick={redo}>
            <Redo2 size={16} />
          </ToolButton>
          <ToolButton title={multiSelection.size > 1 ? 'Tidy up the selected ideas' : 'Tidy up the whole map'} disabled={doc.nodes.length < 2} onClick={arrange}>
            <Workflow size={16} />
          </ToolButton>
          {exportName !== undefined && (
            <ToolButton active={panel === 'export'} title="Export: picture, PDF, or everything" disabled={isEmpty || !!exporting} onClick={() => setPanel((p) => (p === 'export' ? null : 'export'))}>
              <Download size={16} />
            </ToolButton>
          )}
        </div>
        {panel === 'export' && (
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-surface/95 p-1 shadow-sm backdrop-blur">
            {(['png', 'pdf'] as const).map((kind) => (
              <button
                key={kind}
                className="h-8 rounded-lg px-3 text-xs font-medium text-muted hover:bg-border/50 hover:text-foreground"
                onClick={() => {
                  setPanel(null);
                  setExporting(kind);
                }}
              >
                {kind === 'png' ? 'Picture (PNG)' : 'PDF'}
              </button>
            ))}
            {onExportAll && (
              <button
                className="h-8 rounded-lg px-3 text-xs font-medium text-muted hover:bg-border/50 hover:text-foreground"
                title="With all its pictures and files, to keep or to import into another Life Manager"
                onClick={() => {
                  setPanel(null);
                  onExportAll();
                }}
              >
                Everything (ZIP)
              </button>
            )}
          </div>
        )}

        {tool === 'pen' && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface/95 p-1 shadow-sm backdrop-blur">
            <ColorSwatches value={penColor} onChange={setPenColor} />
            <span className="mx-0.5 h-5 w-px bg-border" />
            {STROKE_WIDTHS.map((w) => (
              <ToolButton key={w} active={penWidth === w} title={`Line width ${w}`} onClick={() => setPenWidth(w)}>
                <span className="rounded-full bg-foreground" style={{ width: w + 2, height: w + 2 }} />
              </ToolButton>
            ))}
            <span className="mx-0.5 h-5 w-px bg-border" />
            <button
              type="button"
              onClick={() => setTool('select')}
              disabled={draftCount === 0}
              title="Group everything drawn into one object (Esc)"
              className="flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-medium text-onPrimary disabled:opacity-40"
            >
              <Check size={14} /> Done drawing
            </button>
          </div>
        )}

        {panel === 'shapes' && (
          <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-2 shadow-lg">
            <p className="mb-1.5 px-1 text-[11px] font-medium text-muted">Shapes — click to add, then double-click to label</p>
            <div className="grid grid-cols-6 gap-1">
              {SHAPE_KINDS.map(({ kind, label }) => (
                <button
                  key={kind}
                  type="button"
                  title={label}
                  onClick={() => {
                    createShapeNode(kind);
                    setPanel(null);
                  }}
                  className="flex h-11 items-center justify-center rounded-lg text-muted transition-colors hover:bg-background hover:text-foreground"
                >
                  <ShapeGlyph kind={kind} size={24} />
                </button>
              ))}
            </div>
          </div>
        )}

        {panel === 'emoji' && (
          <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-2 shadow-lg">
            <div className="mb-1.5 flex gap-1 overflow-x-auto pb-1">
              {EMOJI_CATEGORIES.map((c, i) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => setEmojiCategory(i)}
                  className={clsx(
                    'shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                    emojiCategory === i ? 'bg-primary/15 text-primary' : 'text-muted hover:text-foreground'
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-8 gap-0.5">
              {EMOJI_CATEGORIES[emojiCategory].emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    createEmojiNode(emoji);
                    setPanel(null);
                  }}
                  className="flex h-9 items-center justify-center rounded-lg text-xl transition-transform hover:scale-125 hover:bg-background"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <p className="mt-1.5 px-1 text-[10px] text-muted">Tip: emojis also work inside any text idea (Win + . on Windows).</p>
          </div>
        )}
      </div>
      )}

      {/* Selection toolbar */}
      {showSelectionBar && (
        <div
          data-ui
          className="absolute bottom-2 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-border bg-surface/95 p-1 shadow-lg backdrop-blur"
          style={{ cursor: 'default' }}
        >
          {multiSelection.size > 0 ? (
            <>
              <span className="px-2 text-xs font-medium text-muted">{multiSelection.size} selected</span>
              <Divider />
              <ColorSwatches value="default" onChange={setMultiSelectionColor} />
              <Divider />
              {doc.nodes.some((n) => multiSelection.has(n.id) && isLabelled(n) && n.text?.trim()) && (
                <ToolButton title="Make these tasks" onClick={() => void makeReal('task', [...multiSelection])}>
                  <CheckSquare size={15} />
                </ToolButton>
              )}
              <ToolButton title="Delete (Del)" onClick={deleteSelection} danger>
                <Trash2 size={15} />
              </ToolButton>
            </>
          ) : (
            <>
              {!(selectedNode && (selectedNode.type === 'emoji' || selectedNode.type === 'link' || selectedNode.type === 'ref')) && (
                <ColorSwatches value={selectedColor ?? 'default'} onChange={setSelectionColor} />
              )}
              {selectedNode?.type === 'text' && (
                <>
                  <Divider />
                  {(['rounded', 'pill', 'plain'] as MindMapNodeShape[]).map((shape) => (
                    <ToolButton
                      key={shape}
                      active={(selectedNode.shape ?? 'rounded') === shape}
                      title={shape === 'plain' ? 'Plain text' : shape === 'pill' ? 'Pill' : 'Box'}
                      onClick={() => updateNode(selectedNode.id, { shape })}
                    >
                      <span
                        className={clsx(
                          'block h-3 w-4 border-[1.5px] border-current',
                          shape === 'rounded' && 'rounded-[3px]',
                          shape === 'pill' && 'rounded-full',
                          shape === 'plain' && 'border-dashed'
                        )}
                      />
                    </ToolButton>
                  ))}
                </>
              )}
              {isLabelled(selectedNode) && (
                <>
                  <Divider />
                  {(['sm', 'md', 'lg', 'xl', 'xxl'] as MindMapFontSize[]).map((size) => (
                    <ToolButton
                      key={size}
                      active={(selectedNode!.fontSize ?? 'md') === size}
                      title={`Text size ${size.toUpperCase()}`}
                      onClick={() => updateNode(selectedNode!.id, { fontSize: size })}
                    >
                      <span className="text-[10px] font-semibold uppercase">{size}</span>
                    </ToolButton>
                  ))}
                  <Divider />
                  {([
                    ['left', AlignLeft],
                    ['center', AlignCenter],
                    ['right', AlignRight],
                  ] as const).map(([align, Icon]) => (
                    <ToolButton
                      key={align}
                      active={selectedNode!.align === align}
                      title={`Align ${align}`}
                      onClick={() => updateNode(selectedNode!.id, { align })}
                    >
                      <Icon size={15} />
                    </ToolButton>
                  ))}
                </>
              )}
              {selectedNode?.type === 'shape' && (
                <>
                  <Divider />
                  <ToolButton
                    active={(selectedNode.fill ?? 'solid') === 'none'}
                    title="Outline only — no fill, so a connector or the canvas behind it shows through"
                    onClick={() => updateNode(selectedNode.id, { fill: (selectedNode.fill ?? 'solid') === 'none' ? 'solid' : 'none' })}
                  >
                    <Square size={15} />
                  </ToolButton>
                  <Divider />
                  <LabelPositionPicker
                    value={selectedNode.labelPosition ?? 'center'}
                    onChange={(labelPosition) => updateNode(selectedNode.id, { labelPosition })}
                  />
                </>
              )}
              {selectedEdge && (
                <>
                  <Divider />
                  <ToolButton active={!!selectedEdge.arrowStart} title="Arrowhead at start" onClick={() => toggleEdgeArrow(selectedEdge.id, 'start')}>
                    <ArrowLeft size={16} />
                  </ToolButton>
                  <ToolButton active={!!selectedEdge.arrowEnd} title="Arrowhead at end" onClick={() => toggleEdgeArrow(selectedEdge.id, 'end')}>
                    <ArrowRight size={16} />
                  </ToolButton>
                </>
              )}
              {selectedNode && (
                <>
                  {selectedNode.type !== 'emoji' && selectedNode.type !== 'link' && selectedNode.type !== 'ref' && <Divider />}
                  {isCard(selectedNode) && (
                    <ToolButton title="Open" onClick={() => void openNode(selectedNode)}>
                      <ExternalLink size={15} />
                    </ToolButton>
                  )}
                  {isCard(selectedNode) && selectedNode.fixedHeight && (
                    <ToolButton title="Fit height to content" onClick={() => updateNode(selectedNode.id, { fixedHeight: false })}>
                      <ChevronsUpDown size={15} />
                    </ToolButton>
                  )}
                  {isLabelled(selectedNode) && !!selectedNode.text?.trim() && (
                    <>
                      <ToolButton title="Make this a goal" onClick={() => void makeReal('goal', [selectedNode.id])}>
                        <Target size={15} />
                      </ToolButton>
                      <ToolButton title="Make this a task" onClick={() => void makeReal('task', [selectedNode.id])}>
                        <CheckSquare size={15} />
                      </ToolButton>
                    </>
                  )}
                  <ToolButton title="Details, notes & link (D)" onClick={() => setDetailsId(selectedNode.id)}>
                    <Info size={16} />
                  </ToolButton>
                  {selectedNode.type === 'drawing' && (
                    <ToolButton title="Edit drawing (double-click)" onClick={() => reopenDrawing(selectedNode.id)}>
                      <Pencil size={15} />
                    </ToolButton>
                  )}
                  <ToolButton title="Add connected idea (Tab)" onClick={() => addChildNode(selectedNode.id)}>
                    <Plus size={16} />
                  </ToolButton>
                  <ToolButton title="Duplicate (Ctrl+D)" onClick={() => duplicateNode(selectedNode.id)}>
                    <Copy size={15} />
                  </ToolButton>
                  <ToolButton title="Bring to front" onClick={() => bringToFront(selectedNode.id)}>
                    <ArrowUpToLine size={15} />
                  </ToolButton>
                  <ToolButton title="Send to back" onClick={() => sendToBack(selectedNode.id)}>
                    <ArrowDownToLine size={15} />
                  </ToolButton>
                </>
              )}
              <Divider />
              <ToolButton title="Delete (Del)" onClick={deleteSelection} danger>
                <Trash2 size={15} />
              </ToolButton>
            </>
          )}
        </div>
      )}

      {/* Zoom controls */}
      <div
        data-ui
        className={clsx(
          'absolute right-2 flex items-center gap-0.5 rounded-xl border border-border bg-surface/95 p-1 shadow-sm backdrop-blur',
          showSelectionBar ? 'bottom-16' : 'bottom-2'
        )}
        style={{ cursor: 'default' }}
      >
        <ToolButton title="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
          <ZoomOut size={16} />
        </ToolButton>
        <button
          onClick={() => setViewport({ ...viewportRef.current, zoom: 1 })}
          title="Reset to 100%"
          className="w-11 text-center text-xs tabular-nums text-muted hover:text-foreground"
        >
          {Math.round(z * 100)}%
        </button>
        <ToolButton title="Zoom in" onClick={() => zoomBy(1.2)}>
          <ZoomIn size={16} />
        </ToolButton>
        <ToolButton title="Fit everything in view (F)" onClick={fitToContent}>
          <Maximize2 size={15} />
        </ToolButton>
      </div>

      {notice && (
        <div
          data-ui
          className="absolute left-1/2 top-14 max-w-[90%] -translate-x-1/2 rounded-lg border border-amber-500/30 bg-surface px-3 py-1.5 text-xs text-amber-600 shadow-sm dark:text-amber-400"
        >
          {notice}
        </div>
      )}

      {insertOpen && (
        <div data-ui className="select-text" style={{ cursor: 'default' }}>
          <MindMapInsertDialog
            data={refData}
            allowLocalPaths={allowLocalPaths}
            onClose={() => {
              setInsertOpen(false);
              requestAnimationFrame(() => containerRef.current?.focus({ preventScroll: true }));
            }}
            onPickRef={createRefNode}
            onPickLink={({ url, ...preview }) => createLinkNode(url, staggeredCenter(), preview)}
          />
        </div>
      )}

      {detailsNode && (
        // data-ui: pointer/key/paste events inside the dialog must never reach the canvas handlers
        // (a Delete keypress on a focused button, a drag inside the notes field). select-text undoes
        // the canvas's own select-none for the dialog's inputs.
        <div data-ui className="select-text" style={{ cursor: 'default' }}>
          <MindMapDetailsDialog
            key={detailsNode.id}
            node={detailsNode}
            nodes={doc.nodes}
            edges={doc.edges}
            onClose={() => {
              setDetailsId(null);
              requestAnimationFrame(() => containerRef.current?.focus({ preventScroll: true }));
            }}
            onSave={(patch) => updateNode(detailsNode.id, patch)}
            onJumpTo={centerOn}
            onEditDrawing={() => reopenDrawing(detailsNode.id)}
            onDelete={() => deleteNode(detailsNode.id)}
            readOnly={readOnly}
            resolved={detailsNode.type === 'ref' ? resolveRef(detailsNode, refData) : undefined}
            onOpen={detailsNode.type === 'link' || detailsNode.type === 'ref' ? () => void openNode(detailsNode) : undefined}
          />
        </div>
      )}

      {exporting && (
        <PrintSheet kind={exporting} name={exportName ?? ''} doc={doc} onDone={() => setExporting(null)}>
          <svg width={1} height={1} className="absolute left-0 top-0 overflow-visible">
            {doc.edges.map((e) => {
              const a = nodeById.get(e.from);
              const b = nodeById.get(e.to);
              if (!a || !b) return null;
              return (
                <g key={e.id}>
                  <path d={edgePath(nodeRect(a), nodeRect(b))} fill="none" stroke={strokeColor(e.color)} strokeWidth={2} strokeLinecap="round" />
                  {e.arrowStart && <path d={arrowHeadPath(nodeRect(a), nodeRect(b), 12, 'a')} fill={strokeColor(e.color)} />}
                  {e.arrowEnd && <path d={arrowHeadPath(nodeRect(a), nodeRect(b), 12, 'b')} fill={strokeColor(e.color)} />}
                </g>
              );
            })}
            {doc.strokes.map((s) => (
              <path key={s.id} d={strokePath(s.points)} fill="none" stroke={strokeColor(s.color)} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </svg>
          {doc.nodes.map((node) => (
            <MindMapNodeView
              key={node.id}
              node={node}
              zoom={1}
              selected={false}
              showHandles={false}
              editing={false}
              printing
              onFinishEditing={() => {}}
              resolved={node.type === 'ref' ? resolveRef(node, refData) : undefined}
            />
          ))}
        </PrintSheet>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void addImageNodes(files, viewportCenterWorld());
        }}
      />
    </div>
  );
}

/** Horizontal text alignment for a text/shape label. An explicit `node.align` always wins;
 * otherwise text nodes keep the original content-based heuristic (left for plain-style or
 * Markdown-rich text, center otherwise) and shapes default to center, matching their only
 * behavior before alignment was configurable. Returns both a flex `justify-*` class (for the
 * shape-label badge, a flex container) and a `text-*` class (for the text itself, in every case). */
function alignClasses(node: MindMapNode, text: string | undefined): { justify: string; text: string } {
  if (node.align === 'left') return { justify: 'justify-start', text: 'text-left' };
  if (node.align === 'right') return { justify: 'justify-end', text: 'text-right' };
  if (node.align === 'center') return { justify: 'justify-center', text: 'text-center' };
  if (node.type === 'shape') return { justify: 'justify-center', text: 'text-center' };
  const plain = node.type === 'text' && (node.shape ?? 'rounded') === 'plain';
  const left = plain || isRichText(text);
  return left ? { justify: 'justify-start', text: 'text-left' } : { justify: 'justify-center', text: 'text-center' };
}

/** Where a shape's label badge sits when `labelPosition` isn't 'center' — a small box pinned to
 * that edge/corner of the node's own bounding box (not SHAPE_LABEL_INSET's "usable interior",
 * which is only used for the center case), independent of the shape's own outline. */
const LABEL_POSITIONS: Record<Exclude<MindMapLabelPosition, 'center'>, CSSProperties> = {
  top: { top: 4, left: '50%', transform: 'translateX(-50%)' },
  bottom: { bottom: 4, left: '50%', transform: 'translateX(-50%)' },
  left: { left: 6, top: '50%', transform: 'translateY(-50%)' },
  right: { right: 6, top: '50%', transform: 'translateY(-50%)' },
  'top-left': { top: 4, left: 6 },
  'top-right': { top: 4, right: 6 },
  'bottom-left': { bottom: 4, left: 6 },
  'bottom-right': { bottom: 4, right: 6 },
};

const LABEL_POSITION_GRID: (MindMapLabelPosition | null)[][] = [
  ['top-left', 'top', 'top-right'],
  ['left', 'center', 'right'],
  ['bottom-left', 'bottom', 'bottom-right'],
];

function LabelPositionPicker({ value, onChange }: { value: MindMapLabelPosition; onChange: (p: MindMapLabelPosition) => void }) {
  return (
    <div className="grid grid-cols-3 gap-0.5 p-0.5" title="Label position on the shape">
      {LABEL_POSITION_GRID.flat().map((pos, i) =>
        pos ? (
          <button
            key={pos}
            type="button"
            title={pos === 'center' ? 'Center (default)' : pos.replace('-', ' ')}
            onClick={() => onChange(pos)}
            className={clsx(
              'flex h-4 w-4 items-center justify-center rounded-sm border',
              value === pos ? 'border-primary bg-primary/20' : 'border-border hover:border-muted'
            )}
          >
            {pos === 'center' && <span className="h-1 w-1 rounded-full bg-current" />}
          </button>
        ) : (
          <span key={i} />
        )
      )}
    </div>
  );
}

function MindMapNodeView({
  node,
  zoom,
  selected,
  showHandles,
  editing,
  onFinishEditing,
  resolved,
  pending,
  printing,
}: {
  node: MindMapNode;
  zoom: number;
  selected: boolean;
  showHandles: boolean;
  editing: boolean;
  onFinishEditing: (text: string) => void;
  resolved?: ResolvedRef;
  pending?: boolean;
  /** On the export sheet: no buttons. */
  printing?: boolean;
}) {
  const [draft, setDraft] = useState(node.text ?? '');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing) {
      setDraft(node.text ?? '');
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // Auto-grow the textarea to its content, so the node grows as you type exactly like it will
  // render afterward (the node's own height is measured back into the document by the editor).
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = '0px';
    ta.style.height = `${ta.scrollHeight}px`;
  }, [draft, editing, node.width]);

  const handleSize = 14 / zoom;
  const type = node.type;
  const textShape = node.shape ?? 'rounded';
  const plain = type === 'text' && textShape === 'plain';
  const textStyle = { fontSize: FONT_SIZE_PX[node.fontSize ?? 'md'], lineHeight: 1.35 };
  // A plain (borderless) text node shows its color as the text color instead of a fill.
  const plainTextColor = plain && node.color !== 'default' && node.text ? strokeColor(node.color) : undefined;
  const hasExtras = !!(node.notes || node.link);

  const labelEditor = (
    <textarea
      ref={textareaRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onFinishEditing(draft)}
      onKeyDown={(e) => {
        // Enter is a real line break (ideas are multi-line Markdown); Ctrl/⌘+Enter or Esc finishes,
        // as does clicking anywhere else.
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      placeholder={type === 'shape' ? 'Label…' : 'Type… Markdown works (# heading, - list, **bold**). Ctrl+Enter to finish'}
      rows={1}
      className={clsx(
        'block w-full resize-none overflow-hidden bg-transparent px-3 py-2 text-foreground outline-none placeholder:text-muted',
        alignClasses(node, draft).text
      )}
      style={{ ...textStyle, userSelect: 'text' }}
    />
  );

  let body: ReactNode;
  if (type === 'link') {
    body = <LinkCard url={node.url ?? ''} title={node.text} image={node.src} favicon={node.favicon} pending={pending} fill={!!node.fixedHeight} />;
  } else if (type === 'ref') {
    body = (
      <RefCard node={node} resolved={resolved ?? { title: node.text ?? '', subtitle: node.subtitle, missing: false }} fill={!!node.fixedHeight} />
    );
  } else if (type === 'image') {
    body = (
      <img
        src={node.src}
        alt=""
        draggable={false}
        className="pointer-events-none h-full w-full rounded-lg object-cover"
        style={{ boxShadow: node.color !== 'default' ? `0 0 0 3px ${nodeBorder(node.color)}` : undefined }}
      />
    );
  } else if (type === 'emoji') {
    body = (
      <span className="pointer-events-none select-none" style={{ fontSize: node.height * 0.8, lineHeight: 1 }}>
        {node.text}
      </span>
    );
  } else if (type === 'drawing') {
    body = (
      <svg viewBox={drawingViewBox(node)} preserveAspectRatio="none" className="pointer-events-none h-full w-full overflow-visible">
        <DrawingStrokes node={node} />
      </svg>
    );
  } else if (type === 'shape') {
    const inset = SHAPE_LABEL_INSET[node.shapeKind ?? 'rounded'];
    const labelPos = node.labelPosition ?? 'center';
    const { justify, text: textAlignClass } = alignClasses(node, editing ? draft : node.text);
    const labelBoxStyle: CSSProperties =
      labelPos === 'center'
        ? { top: `${inset.top}%`, right: `${inset.right}%`, bottom: `${inset.bottom}%`, left: `${inset.left}%` }
        : { ...LABEL_POSITIONS[labelPos], maxWidth: '46%' };
    body = (
      <>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <ShapeBody kind={node.shapeKind} color={node.color} fill={node.fill} />
        </svg>
        <div
          className={clsx('absolute flex items-center overflow-hidden', labelPos === 'center' ? justify : 'justify-center')}
          style={labelBoxStyle}
        >
          {editing ? (
            labelEditor
          ) : (
            <div className={clsx('w-full whitespace-pre-wrap break-words px-1 text-foreground', textAlignClass)} style={textStyle}>
              {node.text ? renderMindMapMarkdown(node.text) : null}
            </div>
          )}
        </div>
      </>
    );
  } else {
    body = editing ? (
      labelEditor
    ) : (
      <div
        className={clsx(
          'w-full whitespace-pre-wrap break-words px-3 py-2 text-foreground',
          alignClasses(node, node.text).text,
          !node.text && 'italic text-muted'
        )}
        style={{ ...textStyle, color: plainTextColor }}
      >
        {node.text ? renderMindMapMarkdown(node.text) : 'Empty idea'}
      </div>
    );
  }

  const boxed = type === 'text' && !plain;

  return (
    <div
      data-node-id={node.id}
      data-autoheight={isAutoHeight(node) ? '' : undefined}
      className={clsx(
        'absolute',
        type !== 'image' && 'flex items-center justify-center',
        selected && 'outline outline-2 outline-primary',
        selected && (type === 'emoji' || type === 'drawing' || type === 'shape') && 'outline-dashed',
        type === 'image' ? 'rounded-lg' : type === 'text' ? (textShape === 'pill' ? 'rounded-full' : 'rounded-xl') : type === 'link' || type === 'ref' ? 'rounded-xl' : 'rounded-md'
      )}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: isAutoHeight(node) ? undefined : node.height,
        minHeight: type === 'text' ? 40 : undefined,
        background: boxed ? nodeBackground(node.color) : undefined,
        border: type === 'text' ? (plain ? '1.5px solid transparent' : `1.5px solid ${nodeBorder(node.color)}`) : undefined,
        boxShadow: boxed && !printing ? '0 1px 2px rgb(0 0 0 / 0.06)' : undefined,
        outlineWidth: selected ? 2 / zoom : undefined,
        outlineOffset: selected ? 3 / zoom : undefined,
      }}
    >
      {body}

      {!printing && (type === 'link' || type === 'ref') && (
        <span
          data-handle="open"
          title={type === 'link' ? 'Open link' : 'Open it where it lives'}
          className="absolute flex items-center justify-center rounded-lg border border-border bg-surface/95 text-muted shadow-sm hover:text-primary"
          style={{ width: 24 / zoom, height: 24 / zoom, top: 6 / zoom, right: 6 / zoom, cursor: 'pointer' }}
        >
          <ExternalLink size={Math.max(7, 13 / zoom)} />
        </span>
      )}

      {!printing && hasExtras && (
        <span
          data-handle="details"
          title={node.notes ? `${node.notes.slice(0, 140)}${node.notes.length > 140 ? '…' : ''}` : node.link}
          className="absolute flex items-center justify-center rounded-full border border-border bg-surface text-accentGoals shadow-sm"
          style={{ width: 18 / zoom, height: 18 / zoom, top: -9 / zoom, left: -9 / zoom, cursor: 'pointer' }}
        >
          {node.notes ? <StickyNote size={Math.max(6, 11 / zoom)} /> : <Link2 size={Math.max(6, 11 / zoom)} />}
        </span>
      )}

      {showHandles && (
        <>
          <span
            data-handle="connect"
            title="Drag to branch out (or tap to add a connected idea)"
            className="absolute flex items-center justify-center rounded-full bg-primary text-onPrimary shadow"
            style={{
              width: handleSize * 1.5,
              height: handleSize * 1.5,
              right: -handleSize * 2,
              top: '50%',
              transform: 'translateY(-50%)',
              cursor: 'crosshair',
            }}
          >
            <Plus size={Math.max(8, handleSize)} strokeWidth={3} />
          </span>
          <span
            data-handle="resize"
            title="Resize"
            className="absolute rounded-sm border-2 border-primary bg-surface"
            style={{ width: handleSize, height: handleSize, right: -handleSize / 2, bottom: -handleSize / 2, cursor: 'nwse-resize' }}
          />
        </>
      )}
    </div>
  );
}

function Divider() {
  return <span className="mx-0.5 h-5 w-px bg-border" />;
}

function ToolButton({
  active,
  disabled,
  danger,
  title,
  onClick,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        'flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 transition-colors disabled:opacity-30',
        active ? 'bg-primary/15 text-primary' : danger ? 'text-muted hover:bg-red-500/10 hover:text-red-500' : 'text-muted hover:bg-background hover:text-foreground'
      )}
    >
      {children}
    </button>
  );
}

function ColorSwatches({ value, onChange }: { value: MindMapColor; onChange: (c: MindMapColor) => void }) {
  return (
    <div className="flex items-center gap-1 px-1">
      {MINDMAP_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-label={`Color ${c}`}
          onClick={() => onChange(c)}
          className={clsx('h-5 w-5 rounded-full border border-border transition-transform', value === c ? 'scale-110 ring-2 ring-primary ring-offset-1 ring-offset-surface' : 'hover:scale-110')}
          style={{ background: c === 'default' ? 'rgb(var(--color-surface))' : strokeColor(c) }}
        />
      ))}
    </div>
  );
}
