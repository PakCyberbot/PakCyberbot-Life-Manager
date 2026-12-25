import { describe, expect, it } from 'vitest';
import { arrangeNodes, buildTimeline, MIND_MAP_TEMPLATES, monthTicks, placeOnTimeline, type Goal, type MindMapNode, type Milestone } from './index';

const node = (id: string, x = 0, y = 0, height = 40): MindMapNode => ({ id, type: 'text', x, y, width: 100, height, color: 'default' });
const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to, color: 'default' as const });
const overlaps = (nodes: MindMapNode[]) =>
  nodes.some((a, i) => nodes.slice(i + 1).some((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));

describe('arrangeNodes', () => {
  it('leaves nothing overlapping, even with loops, loose ideas and separate maps', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'x', 'y', 'z'];
    const nodes = ids.map((id, i) => node(id, i * 3, i * 5, 30 + i * 12));
    const edges = [edge('a', 'b'), edge('a', 'c'), edge('a', 'd'), edge('a', 'e'), edge('b', 'f'), edge('b', 'g'), edge('g', 'a'), edge('x', 'y'), edge('y', 'x')];
    expect(overlaps(arrangeNodes(nodes, edges))).toBe(false);
  });
  it('puts branches either side of the main idea', () => {
    const out = arrangeNodes(['r', '1', '2', '3', '4'].map((id, i) => node(id, 0, i)), ['1', '2', '3', '4'].map((id) => edge('r', id)));
    const root = out[0];
    expect(out.filter((n) => n.x > root.x)).toHaveLength(2);
    expect(out.filter((n) => n.x < root.x)).toHaveLength(2);
  });
  it('moves only what was selected', () => {
    const nodes = [node('a'), node('b'), node('c', 7, 7)];
    expect(arrangeNodes(nodes, [edge('a', 'b')], new Set(['a', 'b']))[2]).toBe(nodes[2]);
  });
  it('gives tidy templates with fresh ids', () => {
    for (const t of MIND_MAP_TEMPLATES) {
      expect(overlaps(t.build().nodes), t.name).toBe(false);
      expect(t.build().nodes[0].id).not.toBe(t.build().nodes[0].id);
    }
  });
});

describe('buildTimeline', () => {
  const goal = (id: string, extra: Partial<Goal>) => ({ id, title: id, status: 'active', createdAt: '2026-01-10T12:00:00.000Z', ...extra }) as Goal;
  const ms = (goalId: string, dueDate: string | null, completed = 0) => ({ id: dueDate, goalId, title: 'm', dueDate, completed }) as unknown as Milestone;

  it('orders by finish, marks late work and leaves abandoned goals out', () => {
    const rows = buildTimeline(
      [goal('open', {}), goal('later', { targetDate: '2026-09-01' }), goal('late', { targetDate: '2026-03-01' }), goal('gone', { status: 'abandoned' })],
      [ms('open', '2026-08-01'), ms('later', '2026-02-01'), ms('later', '2026-02-02', 1), ms('later', null)],
      '2026-05-01'
    );
    expect(rows.map((r) => [r.goal.id, r.end, r.open, r.late])).toEqual([
      ['late', '2026-03-01', false, true],
      ['later', '2026-09-01', false, false],
      ['open', '2026-08-01', true, false],
    ]);
    expect(rows[1].marks.map((m) => m.late)).toEqual([true, false]);
  });
  it('places dates and thins month labels', () => {
    expect(placeOnTimeline('2026-01-16', '2026-01-01', '2026-01-31')).toBe(0.5);
    expect(monthTicks('2026-01-15', '2026-04-15')).toEqual(['2026-02-01', '2026-03-01', '2026-04-01']);
    expect(monthTicks('2024-01-01', '2026-12-31').length).toBeLessThanOrEqual(14);
  });
});
