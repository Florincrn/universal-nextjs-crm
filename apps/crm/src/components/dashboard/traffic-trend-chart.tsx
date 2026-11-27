"use client";

import * as React from "react";
import { formatNumber } from "@/lib/utils";

export interface TrendChartPoint {
  label: string;
  primary: number;
  secondary: number;
}

interface TrafficTrendChartProps {
  data: TrendChartPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
  height?: number;
}

const VB_W = 800;
const VB_H = 220;
const PAD_TOP = 10;
const PAD_BOTTOM = 6;
const PLOT_H = VB_H - PAD_TOP - PAD_BOTTOM;

function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    const minY = PAD_TOP;
    const maxY = PAD_TOP + PLOT_H;
    const c1y = Math.min(maxY, Math.max(minY, cp1y));
    const c2y = Math.min(maxY, Math.max(minY, cp2y));
    d += ` C ${cp1x.toFixed(1)} ${c1y.toFixed(1)}, ${cp2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildAreaPath(linePath: string, pts: Array<{ x: number; y: number }>): string {
  if (!linePath || pts.length === 0) return "";
  const baseY = (PAD_TOP + PLOT_H).toFixed(1);
  return `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`;
}

/**
 * Picks up to `maxLabels` evenly spaced labels (always including first and last)
 * so X-axis ticks never collide on narrow mobile viewports.
 */
function pickEvenXLabels(data: TrendChartPoint[], maxLabels = 5): string[] {
  if (data.length === 0) return [];
  if (data.length <= maxLabels) return data.map((d) => d.label);
  const labels: string[] = [];
  for (let k = 0; k < maxLabels; k++) {
    const idx = Math.round((k * (data.length - 1)) / (maxLabels - 1));
    labels.push(data[idx].label);
  }
  return labels;
}

export function TrafficTrendChart({
  data,
  primaryLabel = "Unique visitors",
  secondaryLabel = "Clicks & forms",
  height = 272,
}: TrafficTrendChartProps) {
  const uid = React.useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);
  const plotRef = React.useRef<HTMLDivElement | null>(null);

  const hasTraffic = data.some((d) => d.primary > 0 || d.secondary > 0);
  const rawMax = Math.max(1, ...data.flatMap((d) => [d.primary, d.secondary]));
  const niceStep = Math.max(1, Math.ceil(rawMax / 4));
  const yMax = niceStep * 4;
  const yTicksDesc = [yMax, niceStep * 3, niceStep * 2, niceStep, 0];

  const coords = React.useMemo(() => {
    const n = data.length;
    return data.map((d, i) => {
      const x = n <= 1 ? VB_W / 2 : (i / (n - 1)) * VB_W;
      const y1 = PAD_TOP + PLOT_H - (d.primary / yMax) * PLOT_H;
      const y2 = PAD_TOP + PLOT_H - (d.secondary / yMax) * PLOT_H;
      return { x, y1, y2, pctX: n <= 1 ? 50 : (i / (n - 1)) * 100, ...d };
    });
  }, [data, yMax]);

  const primaryLine = React.useMemo(
    () => buildSmoothPath(coords.map((c) => ({ x: c.x, y: c.y1 }))),
    [coords],
  );
  const primaryArea = React.useMemo(
    () =>
      buildAreaPath(
        primaryLine,
        coords.map((c) => ({ x: c.x, y: c.y1 })),
      ),
    [primaryLine, coords],
  );

  const secondaryLine = React.useMemo(
    () => buildSmoothPath(coords.map((c) => ({ x: c.x, y: c.y2 }))),
    [coords],
  );
  const secondaryArea = React.useMemo(
    () =>
      buildAreaPath(
        secondaryLine,
        coords.map((c) => ({ x: c.x, y: c.y2 })),
      ),
    [secondaryLine, coords],
  );

  const xLabels = React.useMemo(() => pickEvenXLabels(data, 5), [data]);

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!plotRef.current || coords.length === 0) return;
    const rect = plotRef.current.getBoundingClientRect();
    const relPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const dist = Math.abs(coords[i].pctX - relPct);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHoverIdx(best);
  }

  const active = hoverIdx !== null ? coords[hoverIdx] : null;
  const plotHeight = Math.max(160, height - 30);

  return (
    <div className="w-full select-none">
      <div className="flex gap-3">
        {/* Crisp HTML Y-axis ticks (never stretched by SVG aspect ratio) */}
        <div
          className="flex shrink-0 flex-col justify-between py-1 text-right text-[12px] font-light text-[#8E9AA8] tabular-nums"
          style={{ height: plotHeight }}
          aria-hidden="true"
        >
          {yTicksDesc.map((val) => (
            <span key={val} className="leading-none">
              {val}
            </span>
          ))}
        </div>

        {/* Plot Area */}
        <div
          ref={plotRef}
          className="relative min-w-0 flex-1"
          style={{ height: plotHeight }}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <svg
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            preserveAspectRatio="none"
            className="h-full w-full"
            role="img"
            aria-label={`${primaryLabel} and ${secondaryLabel}`}
          >
            <defs>
              <linearGradient id={`p-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1350C6" stopOpacity={0.34} />
                <stop offset="100%" stopColor="#1350C6" stopOpacity={0} />
              </linearGradient>
              <linearGradient id={`s-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34D399" stopOpacity={0.18} />
                <stop offset="100%" stopColor="#34D399" stopOpacity={0} />
              </linearGradient>
            </defs>

            {yTicksDesc.map((val) => {
              const y = PAD_TOP + PLOT_H - (val / yMax) * PLOT_H;
              return (
                <line
                  key={val}
                  x1={0}
                  x2={VB_W}
                  y1={y}
                  y2={y}
                  stroke="#222A33"
                  strokeDasharray={val === 0 ? undefined : "2 4"}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}

            {primaryArea ? <path d={primaryArea} fill={`url(#p-${uid})`} /> : null}
            {secondaryArea ? <path d={secondaryArea} fill={`url(#s-${uid})`} /> : null}
            {primaryLine ? (
              <path
                d={primaryLine}
                fill="none"
                stroke="#4D88FF"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {secondaryLine ? (
              <path
                d={secondaryLine}
                fill="none"
                stroke="#34D399"
                strokeWidth={1.75}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>

          {/* HTML crosshair & crisp circular dots (immune to SVG aspect stretching) */}
          {active ? (
            <>
              <div
                className="pointer-events-none absolute top-2 bottom-1 w-px bg-[#33404F]"
                style={{ left: `${active.pctX}%` }}
              />
              <span
                className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border-2 border-[#1350C6] bg-[#F4F5F6]"
                style={{ left: `${active.pctX}%`, top: `${(active.y1 / VB_H) * 100}%` }}
              />
              <span
                className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border-2 border-[#34D399] bg-[#F4F5F6]"
                style={{ left: `${active.pctX}%`, top: `${(active.y2 / VB_H) * 100}%` }}
              />
              <div
                className="pointer-events-none absolute top-2 z-10 min-w-[175px] border border-[#33404F] bg-[#13181D] px-3.5 py-2.5 text-[13px] text-[#F4F5F6] shadow-[0_2.8px_2.2px_rgba(0,0,0,0.08),0_12.5px_10px_rgba(0,0,0,0.16),0_41.8px_33.4px_rgba(0,0,0,0.28)]"
                style={{
                  left: active.pctX > 62 ? undefined : `calc(${active.pctX}% + 12px)`,
                  right: active.pctX > 62 ? `calc(${100 - active.pctX}% + 12px)` : undefined,
                }}
              >
                <div className="mb-1.5 font-medium text-[#B0BAC6]">{active.label}</div>
                <div className="flex items-center justify-between gap-4 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-secondary">
                    <span className="h-2 w-2 bg-[#4D88FF]" />
                    {primaryLabel}
                  </span>
                  <strong className="font-semibold text-ink">{formatNumber(active.primary)}</strong>
                </div>
                <div className="mt-1 flex items-center justify-between gap-4 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-secondary">
                    <span className="h-2 w-2 bg-[#34D399]" />
                    {secondaryLabel}
                  </span>
                  <strong className="font-semibold text-ink">
                    {formatNumber(active.secondary)}
                  </strong>
                </div>
              </div>
            </>
          ) : null}

          {!hasTraffic ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="border border-border bg-surface px-5 py-3 text-center">
                <p className="font-heading text-[15px] font-semibold text-ink">
                  No traffic recorded yet
                </p>
                <p className="mt-1 text-[13.5px] font-light text-secondary">
                  Analytics appear automatically as visitors browse your website.
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Evenly spaced crisp HTML X-axis labels */}
      {xLabels.length > 0 ? (
        <div className="mt-2.5 flex items-center justify-between pl-9 text-[12px] font-light text-[#8E9AA8] tabular-nums">
          {xLabels.map((lbl, idx) => (
            <span key={`${lbl}-${idx}`} className="whitespace-nowrap">
              {lbl}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
