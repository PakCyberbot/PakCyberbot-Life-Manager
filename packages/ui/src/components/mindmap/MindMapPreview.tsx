import { useMemo } from 'react';
import { Network } from 'lucide-react';
import clsx from 'clsx';
import { parseMindMapData, type MindMapData, type MindMapNode } from '@life-manager/shared';
import { arrowHeadPath, contentBounds, edgePath, nodeRect, strokeColor, strokePath } from './mindmapGeometry';
import { DrawingStrokes, drawingViewBox, ShapeBody } from './mindmapShapes';
import { plainFirstLine } from './mindmapMarkdown';

/** A static, read-only thumbnail of a whole map, drawn straight from its JSON as one SVG scaled to
 * fit — no stored thumbnail image needed, so a preview can never go stale relative to the map. */
export function MindMapPreview({ data, className }: { data: string | MindMapData; className?: string }) {
  const parsed = useMemo(() => (typeof data === 'string' ? parseMindMapData(data) : data), [data]);
  const bounds = contentBounds(parsed);

  if (!bounds) {
    return (
      <div className={clsx('flex items-center justify-center text-muted/60', className)}>
        <Network size={28} />
      </div>
    );
  }

  const pad = Math.max(20, Math.max(bounds.width, bounds.height) * 0.05);
  const nodeById = new Map(parsed.nodes.map((n) => [n.id, n]));

  return (
    <svg
      className={className}
      viewBox={`${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {parsed.edges.map((e) => {
        const a = nodeById.get(e.from);
        const b = nodeById.get(e.to);
        if (!a || !b) return null;
        return (
          <g key={e.id}>
            <path d={edgePath(nodeRect(a), nodeRect(b))} fill="none" stroke={strokeColor(e.color)} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            {e.arrowStart && <path d={arrowHeadPath(nodeRect(a), nodeRect(b), 12, 'a')} fill={strokeColor(e.color)} />}
            {e.arrowEnd && <path d={arrowHeadPath(nodeRect(a), nodeRect(b), 12, 'b')} fill={strokeColor(e.color)} />}
          </g>
        );
      })}
      {parsed.strokes.map((s) => (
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
      {parsed.nodes.map((n) => (
        <PreviewNode key={n.id} node={n} />
      ))}
    </svg>
  );
}

function firstLine(text: string | undefined, width: number): string {
  const label = plainFirstLine(text);
  const maxChars = Math.max(4, Math.floor(width / 9));
  return label.length > maxChars ? `${label.slice(0, maxChars - 1)}…` : label;
}

function PreviewNode({ node: n }: { node: MindMapNode }) {
  const label = (
    <text
      x={n.x + n.width / 2}
      y={n.y + n.height / 2}
      textAnchor="middle"
      dominantBaseline="middle"
      fontSize={14}
      fill={n.type === 'text' && n.shape === 'plain' && n.color !== 'default' ? strokeColor(n.color) : 'rgb(var(--color-foreground))'}
    >
      {firstLine(n.text, n.width)}
    </text>
  );

  switch (n.type) {
    case 'link':
    case 'ref': {
      const imageH = n.type === 'link' && n.src ? n.height * 0.55 : 0;
      return (
        <g>
          <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={10} fill="rgb(var(--color-surface))" stroke="rgb(var(--color-border))" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          {imageH > 0 && <image href={n.src} x={n.x} y={n.y} width={n.width} height={imageH} preserveAspectRatio="xMidYMid slice" />}
          <text x={n.x + 10} y={n.y + imageH + (n.height - imageH) / 2} dominantBaseline="middle" fontSize={14} fill="rgb(var(--color-foreground))">
            {firstLine(n.text || n.url, n.width - 20)}
          </text>
        </g>
      );
    }
    case 'image':
      return <image href={n.src} x={n.x} y={n.y} width={n.width} height={n.height} preserveAspectRatio="xMidYMid slice" />;
    case 'emoji':
      return (
        <text x={n.x + n.width / 2} y={n.y + n.height / 2} textAnchor="middle" dominantBaseline="central" fontSize={n.height * 0.8}>
          {n.text}
        </text>
      );
    case 'drawing':
      return (
        <svg x={n.x} y={n.y} width={n.width} height={n.height} viewBox={drawingViewBox(n)} preserveAspectRatio="none" overflow="visible">
          <DrawingStrokes node={n} />
        </svg>
      );
    case 'shape':
      return (
        <g>
          <svg x={n.x} y={n.y} width={n.width} height={n.height} viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible">
            <ShapeBody kind={n.shapeKind} color={n.color} fill={n.fill} />
          </svg>
          {label}
        </g>
      );
    default: {
      const plain = n.shape === 'plain';
      const rx = n.shape === 'pill' ? n.height / 2 : 10;
      return (
        <g>
          {!plain && (
            <>
              <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={rx} fill="rgb(var(--color-surface))" />
              <rect
                x={n.x}
                y={n.y}
                width={n.width}
                height={n.height}
                rx={rx}
                fill={n.color === 'default' ? 'transparent' : strokeColor(n.color)}
                fillOpacity={0.16}
                stroke={n.color === 'default' ? 'rgb(var(--color-border))' : strokeColor(n.color)}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
          {label}
        </g>
      );
    }
  }
}
