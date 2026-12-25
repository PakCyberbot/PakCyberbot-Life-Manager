import { useEffect, useRef, useState } from 'react';
import { axisTicks, type ChartPoint } from '@life-manager/shared';

const HEIGHT = 170;
const PAD = { top: 22, right: 12, bottom: 24, left: 46 };

const compact = (n: number) => (Math.abs(n) >= 10_000 ? new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n) : n.toLocaleString());

export type ChartTone = 'money' | 'health' | 'tasks';

/** One series as a line (spaced by real dates) or columns. Point at it, or use the arrow keys, for
 * exact values; a hidden table carries the same numbers for screen readers. */
export function TrendChart({
  points,
  kind,
  tone,
  label,
  formatValue,
  formatDate,
  wholeNumbers,
  sensitive,
}: {
  points: ChartPoint[];
  kind: 'line' | 'bar';
  tone: ChartTone;
  label: string;
  formatValue: (value: number) => string;
  formatDate: (date: string) => string;
  wholeNumbers?: boolean;
  /** Numbers are covered in privacy mode. */
  sensitive?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const color = `rgb(var(--color-chart-${tone}))`;
  const ticks = axisTicks(points.map((p) => p.value), kind === 'bar', wholeNumbers);
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + innerH - ((v - low) / (high - low)) * innerH;
  const band = innerW / points.length;
  const times = points.map((p) => Date.parse(p.date));
  const span = times[times.length - 1] - times[0];
  const x = (i: number) =>
    kind === 'bar' ? PAD.left + band * (i + 0.5) : PAD.left + 6 + (span > 0 ? ((times[i] - times[0]) / span) * (innerW - 12) : (innerW - 12) / 2);
  const last = points.length - 1;
  // The latest value is always worth reading; for columns, the tallest is too.
  const peak = points.reduce((best, p, i) => (p.value > points[best].value ? i : best), 0);
  // They'd run into each other when the two columns are neighbours on a narrow chart.
  const labelled = kind === 'line' ? [last] : (peak !== last && (last - peak) * band < 60 ? [peak] : [...new Set([peak, last])]).filter((i) => points[i].value !== 0);

  // As many dates as fit, always including the last.
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor(innerW / 62))));
  const dateLabels: number[] = [];
  for (let i = last; i >= 0; i -= every) {
    if (dateLabels.length === 0 || x(dateLabels[dateLabels.length - 1]) - x(i) >= 54) dateLabels.push(i);
  }

  const nearest = (clientX: number) => {
    const px = clientX - box.current!.getBoundingClientRect().left;
    return points.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0);
  };
  const anchor = (i: number): 'start' | 'middle' | 'end' => (x(i) > width - 40 ? 'end' : x(i) < PAD.left + 20 ? 'start' : 'middle');

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={`${label}. Use the left and right arrow keys to read values.`}
      className="relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onPointerMove={(e) => setActive(nearest(e.clientX))}
      onPointerDown={(e) => setActive(nearest(e.clientX))}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setActive((a) => Math.min(last, Math.max(0, (a ?? (e.key === 'ArrowLeft' ? last + 1 : last - 1)) + (e.key === 'ArrowRight' ? 1 : -1))));
      }}
    >
      <svg width={width} height={HEIGHT} aria-hidden className={sensitive ? 'chart-private' : undefined}>
        {width > 0 && (
          <>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="rgb(var(--color-border))" />
                <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                  {compact(t)}
                </text>
              </g>
            ))}
            {dateLabels.map((i) => (
              <text key={i} data-date x={x(i)} y={HEIGHT - 6} textAnchor={kind === 'bar' ? 'middle' : anchor(i)} className="fill-muted text-[11px]">
                {formatDate(points[i].date)}
              </text>
            ))}
            {kind === 'line' ? (
              <>
                {active !== null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + innerH} stroke="rgb(var(--color-muted))" />}
                {points.length > 1 && (
                  <>
                    {/* Shading only means something when it reaches down to zero. */}
                    {low === 0 && <path
                      d={`M${points.map((p, i) => `${x(i)},${y(p.value)}`).join('L')}L${x(last)},${PAD.top + innerH}L${x(0)},${PAD.top + innerH}Z`}
                      fill={color}
                      opacity={0.1}
                    />}
                    <path
                      d={`M${points.map((p, i) => `${x(i)},${y(p.value)}`).join('L')}`}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </>
                )}
                {[...new Set([last, active ?? last])].map((i) => (
                  <circle key={i} cx={x(i)} cy={y(points[i].value)} r={4.5} fill={color} stroke="rgb(var(--color-surface))" strokeWidth={2} />
                ))}
              </>
            ) : (
              points.map((p, i) => {
                const w = Math.min(24, band * 0.6);
                const h = y(0) - y(p.value);
                const r = Math.min(4, h, w / 2);
                return h <= 0 ? null : (
                  <path
                    key={p.date}
                    d={`M${x(i) - w / 2},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}Z`}
                    fill={color}
                    opacity={active === null || active === i ? 1 : 0.5}
                  />
                );
              })
            )}
            {active === null &&
              labelled.map((i) => (
                <text key={i} x={x(i)} y={y(points[i].value) - 9} textAnchor={anchor(i)} className="fill-foreground text-xs font-semibold">
                  {compact(points[i].value)}
                </text>
              ))}
          </>
        )}
      </svg>
      {active !== null && width > 0 && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-border bg-surface px-2.5 py-1 text-xs shadow-lg"
          style={x(active) > width / 2 ? { right: width - x(active) + 10 } : { left: x(active) + 10 }}
        >
          <span className={sensitive ? 'private font-semibold' : 'font-semibold'}>{formatValue(points[active].value)}</span>
          <span className="ml-2 text-muted">{formatDate(points[active].date)}</span>
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.date}>
              <th scope="row">{formatDate(p.date)}</th>
              <td>{formatValue(p.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
