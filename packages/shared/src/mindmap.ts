import { emptyMindMapData, newId, type MindMapColor, type MindMapData, type MindMapEdge, type MindMapNode, type MindMapShapeKind } from './index';

// Tidy layout and ready-made maps. Pure, so the editor and the "new map" dialog share it.

const GAP_X = 80;
const GAP_Y = 24;
const GAP_MAPS = 80;

/** Lays connected ideas out as trees: the main idea in the middle, branches either side. Ideas
 * connected to nothing go in rows underneath. With `only`, everything else stays put. */
export function arrangeNodes(nodes: MindMapNode[], edges: MindMapEdge[], only?: ReadonlySet<string>): MindMapNode[] {
  const moving = nodes.filter((n) => !only || only.has(n.id));
  if (moving.length < 2) return nodes;
  const byId = new Map(moving.map((n) => [n.id, n]));
  const near = new Map<string, Set<string>>(moving.map((n) => [n.id, new Set()]));
  const hasParent = new Set<string>();
  for (const e of edges) {
    if (e.from === e.to || !byId.has(e.from) || !byId.has(e.to)) continue;
    near.get(e.from)!.add(e.to);
    near.get(e.to)!.add(e.from);
    hasParent.add(e.to);
  }

  const place = new Map<string, { x: number; y: number }>();
  const left = Math.min(...moving.map((n) => n.x));
  const top = Math.min(...moving.map((n) => n.y));
  let cursor = top;
  const seen = new Set<string>();
  const groupOf = (id: string) => {
    const ids = [id];
    seen.add(id);
    for (let i = 0; i < ids.length; i++) for (const next of near.get(ids[i])!) if (!seen.has(next)) (seen.add(next), ids.push(next));
    return ids;
  };

  for (const n of moving) {
    if (seen.has(n.id) || near.get(n.id)!.size === 0) continue;
    const group = groupOf(n.id);
    const starts = group.filter((id) => !hasParent.has(id));
    const root = (starts.length > 0 ? starts : group).reduce((a, b) => (near.get(b)!.size > near.get(a)!.size ? b : a));

    // Every idea hangs off the one it was first reached from, in its present top-to-bottom order.
    const children = new Map<string, string[]>();
    const reached = new Set([root]);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const kids = [...near.get(queue[i])!].filter((id) => !reached.has(id)).sort((a, b) => byId.get(a)!.y - byId.get(b)!.y);
      kids.forEach((id) => reached.add(id));
      children.set(queue[i], kids);
      queue.push(...kids);
    }
    const tall = new Map<string, number>();
    const stack = (ids: string[]) => ids.reduce((sum, id) => sum + tall.get(id)!, 0) + GAP_Y * Math.max(0, ids.length - 1);
    for (const id of [...queue].reverse()) tall.set(id, Math.max(byId.get(id)!.height, stack(children.get(id)!)));

    const spots = new Map<string, { x: number; y: number }>();
    const branch = (parent: string, ids: string[], side: 1 | -1) => {
      const p = byId.get(parent)!;
      const at = spots.get(parent)!;
      let y = at.y + p.height / 2 - stack(ids) / 2;
      for (const id of ids) {
        const node = byId.get(id)!;
        spots.set(id, { x: side === 1 ? at.x + p.width + GAP_X : at.x - GAP_X - node.width, y: y + (tall.get(id)! - node.height) / 2 });
        branch(id, children.get(id)!, side);
        y += tall.get(id)! + GAP_Y;
      }
    };
    spots.set(root, { x: 0, y: 0 });
    const first = children.get(root)!;
    let right = first;
    if (first.length > 3) {
      const half = stack(first) / 2;
      let used = 0;
      const cut = first.findIndex((id) => (used += tall.get(id)! + GAP_Y) >= half);
      right = first.slice(0, cut + 1);
    }
    branch(root, right, 1);
    branch(root, first.slice(right.length), -1);

    const minX = Math.min(...[...spots.values()].map((s) => s.x));
    const minY = Math.min(...[...spots.values()].map((s) => s.y));
    let bottom = cursor;
    for (const [id, s] of spots) {
      const spot = { x: Math.round(left + s.x - minX), y: Math.round(cursor + s.y - minY) };
      place.set(id, spot);
      bottom = Math.max(bottom, spot.y + byId.get(id)!.height);
    }
    cursor = bottom + GAP_MAPS;
  }

  let x = left;
  let rowHeight = 0;
  for (const n of moving) {
    if (place.has(n.id)) continue;
    if (x > left && x + n.width > left + 1000) {
      x = left;
      cursor += rowHeight + GAP_Y;
      rowHeight = 0;
    }
    place.set(n.id, { x, y: cursor });
    x += n.width + GAP_Y;
    rowHeight = Math.max(rowHeight, n.height);
  }
  return nodes.map((n) => (place.has(n.id) ? { ...n, ...place.get(n.id)! } : n));
}

interface Idea {
  text: string;
  color?: MindMapColor;
  children?: Idea[];
}

function fromTree(root: Idea): MindMapData {
  const nodes: MindMapNode[] = [];
  const edges: MindMapEdge[] = [];
  const add = (idea: Idea, depth: number, parent?: string, inherited: MindMapColor = 'default') => {
    const color = idea.color ?? inherited;
    const id = newId();
    nodes.push({ id, type: 'text', x: 0, y: nodes.length, width: depth === 0 ? 220 : 180, height: depth === 0 ? 52 : 40, text: idea.text, color, shape: depth === 0 ? 'pill' : 'rounded', fontSize: depth === 0 ? 'lg' : 'md' });
    if (parent) edges.push({ id: newId(), from: parent, to: id, color });
    idea.children?.forEach((c) => add(c, depth + 1, id, color));
  };
  add(root, 0);
  return { ...emptyMindMapData(), nodes: arrangeNodes(nodes, edges), edges };
}

function boxes(items: { text: string; color: MindMapColor }[], kind: MindMapShapeKind): MindMapData {
  const nodes = items.map<MindMapNode>((it, i) => ({
    id: newId(), type: 'shape', shapeKind: kind, x: (i % 2) * 340, y: Math.floor(i / 2) * 240, width: 320, height: 220, text: it.text, color: it.color, fontSize: 'lg', labelPosition: 'top',
  }));
  return { ...emptyMindMapData(), nodes };
}

const list = (...texts: string[]): Idea[] => texts.map((text) => ({ text }));

export const MIND_MAP_TEMPLATES: { id: string; name: string; build: () => MindMapData }[] = [
  {
    id: 'brainstorm',
    name: 'Brainstorm',
    build: () =>
      fromTree({
        text: 'Main idea',
        children: [
          { text: 'Why it matters', color: 'violet', children: list('…') },
          { text: 'Who it helps', color: 'blue', children: list('…') },
          { text: 'How it could work', color: 'emerald', children: list('…', '…') },
          { text: 'What could go wrong', color: 'rose', children: list('…') },
          { text: 'First step', color: 'amber', children: list('…') },
        ],
      }),
  },
  {
    id: 'project',
    name: 'Project plan',
    build: () =>
      fromTree({
        text: 'Project',
        children: [
          { text: 'Outcome', color: 'violet', children: list('Done looks like…') },
          { text: 'Steps', color: 'blue', children: list('First', 'Next', 'Last') },
          { text: 'People', color: 'teal', children: list('Who helps') },
          { text: 'Money and tools', color: 'amber', children: list('Budget', 'Tools') },
          { text: 'Risks', color: 'rose', children: list('What if…') },
        ],
      }),
  },
  {
    id: 'decision',
    name: 'Decision',
    build: () =>
      fromTree({
        text: 'What should I do?',
        children: [
          { text: 'Option A', color: 'blue', children: list('For', 'Against') },
          { text: 'Option B', color: 'violet', children: list('For', 'Against') },
          { text: 'Do nothing', color: 'default', children: list('What happens?') },
        ],
      }),
  },
  {
    id: 'book',
    name: 'Book notes',
    build: () =>
      fromTree({
        text: 'Book title',
        children: [
          { text: 'Big ideas', color: 'violet', children: list('…', '…') },
          { text: 'Quotes', color: 'blue', children: list('…') },
          { text: 'Questions', color: 'amber', children: list('…') },
          { text: 'What I will do', color: 'emerald', children: list('…') },
        ],
      }),
  },
  {
    id: 'week',
    name: 'Week',
    build: () =>
      fromTree({
        text: 'This week',
        children: [
          { text: 'Must happen', color: 'rose', children: list('…', '…') },
          { text: 'Would be good', color: 'amber', children: list('…') },
          { text: 'Health', color: 'teal', children: list('…') },
          { text: 'People', color: 'blue', children: list('…') },
        ],
      }),
  },
  {
    id: 'swot',
    name: 'Strengths and weaknesses',
    build: () =>
      boxes(
        [
          { text: 'Strengths', color: 'emerald' },
          { text: 'Weaknesses', color: 'rose' },
          { text: 'Opportunities', color: 'blue' },
          { text: 'Threats', color: 'amber' },
        ],
        'rounded'
      ),
  },
];
