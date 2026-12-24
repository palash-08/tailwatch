import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { HistoryPoint } from "../lib/types";

const COLORS = ["#6d6aff", "#f8c735", "#b67aee", "#86a2a9", "#23bcb5", "#ee78ab"];
const MAX_DRAW_POINTS = 480;

function downsample(points: HistoryPoint[], max = MAX_DRAW_POINTS): HistoryPoint[] {
  if (points.length <= max) return points;
  const out: HistoryPoint[] = [];
  const last = points.length - 1;
  for (let i = 0; i < max; i += 1) {
    out.push(points[Math.round((i * last) / (max - 1))]!);
  }
  return out;
}

function formatHoverTime(t: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(t));
}

export function HistoryChart({
  series,
  labels,
  metric,
  loading,
}: {
  series: Record<string, HistoryPoint[]>;
  labels: Record<string, string>;
  metric: "cpuPct" | "memPct";
  loading?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 220 });
  const [hover, setHover] = useState<{ x: number; y: number; t: number; w: number; h: number } | null>(null);
  const ids = Object.keys(series);
  const pad = { l: 34, r: 12, t: 12, b: 18 };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize({ w: Math.max(1, Math.round(rect.width)), h: Math.max(1, Math.round(rect.height)) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bounds = useMemo(() => {
    const times = ids.flatMap((id) => (series[id] ?? []).map((p) => p.t)).filter((t) => Number.isFinite(t));
    const now = Date.now();
    const minT = times.length ? Math.min(...times) : now - 3600_000;
    const maxT = times.length ? Math.max(...times) : now;
    return { minT, maxT: Math.max(maxT, minT + 1) };
  }, [ids, series]);

  const drawn = useMemo(() => {
    const next: Record<string, HistoryPoint[]> = {};
    for (const id of ids) {
      next[id] = downsample((series[id] ?? []).filter((p) => p[metric] != null && Number.isFinite(p[metric])));
    }
    return next;
  }, [ids, series, metric]);

  function xOf(t: number) {
    return pad.l + ((t - bounds.minT) / (bounds.maxT - bounds.minT)) * (size.w - pad.l - pad.r);
  }
  function yOf(v: number) {
    const n = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
    return pad.t + (1 - n / 100) * (size.h - pad.t - pad.b);
  }

  function pathFor(id: string) {
    const pts = drawn[id] ?? [];
    if (pts.length === 0) return "";
    return pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.t).toFixed(1)},${yOf(p[metric] ?? 0).toFixed(1)}`)
      .join(" ");
  }

  function pointFromEvent(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const clamped = Math.max(pad.l, Math.min(size.w - pad.r, x));
    const t = bounds.minT + ((clamped - pad.l) / Math.max(1, size.w - pad.l - pad.r)) * (bounds.maxT - bounds.minT);
    setHover({
      x,
      y: e.clientY - rect.top,
      t,
      w: rect.width,
      h: rect.height,
    });
  }

  const tipLeft = hover ? Math.max(8, Math.min(hover.x + 12, hover.w - 176)) : 0;
  const tipTop = hover ? Math.max(8, Math.min(hover.y + 12, hover.h - 118)) : 0;

  return (
    <div
      ref={wrapRef}
      className="chart-wrap"
      onPointerLeave={() => setHover(null)}
      onPointerMove={pointFromEvent}
      onPointerDown={pointFromEvent}
    >
      {loading ? <div className="chart-loading">Loading history</div> : null}
      <svg
        viewBox={`0 0 ${size.w} ${size.h}`}
        width={size.w}
        height={size.h}
        role="img"
        aria-label={`${metric === "cpuPct" ? "CPU" : "Memory"} history`}
      >
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={size.w - pad.r} y1={yOf(v)} y2={yOf(v)} stroke="#a5b3c526" />
            <text x={2} y={yOf(v) + 3} fill="#8e8e93" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {v}
            </text>
          </g>
        ))}
        {ids.map((id, i) => (
          <path
            key={id}
            d={pathFor(id)}
            fill="none"
            stroke={COLORS[i % COLORS.length]}
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {hover ? (
          <>
            <line x1={xOf(hover.t)} x2={xOf(hover.t)} y1={pad.t} y2={size.h - pad.b} stroke="#d3d2e694" />
            {ids.map((id, i) => {
              const pts = series[id] ?? [];
              if (pts.length === 0) return null;
              const nearest = pts.reduce((best, p) => (Math.abs(p.t - hover.t) < Math.abs(best.t - hover.t) ? p : best), pts[0]!);
              const value = nearest[metric];
              if (value == null || !Number.isFinite(value)) return null;
              return <circle key={id} cx={xOf(nearest.t)} cy={yOf(value)} r="3" fill={COLORS[i % COLORS.length]} />;
            })}
          </>
        ) : null}
      </svg>
      {hover ? (
        <div className="chart-tip" style={{ left: tipLeft, top: tipTop }}>
          <div className="chart-tip-time">{formatHoverTime(hover.t)} IST</div>
          {ids.map((id, i) => {
            const pts = series[id] ?? [];
            if (pts.length === 0) {
              return (
                <div key={id}>
                  <i style={{ background: COLORS[i % COLORS.length] }} />
                  {labels[id]} —
                </div>
              );
            }
            const nearest = pts.reduce((best, p) => (Math.abs(p.t - hover.t) < Math.abs(best.t - hover.t) ? p : best), pts[0]!);
            const value = nearest?.[metric];
            return (
              <div key={id}>
                <i style={{ background: COLORS[i % COLORS.length] }} />
                {labels[id]} {value == null || !Number.isFinite(value) ? "—" : `${value.toFixed(0)}%`}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function Sparkline({ values, color = "#8fd4a4" }: { values: number[]; color?: string }) {
  const w = 240;
  const h = 42;
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) return <svg className="spark" viewBox={`0 0 ${w} ${h}`} />;
  const max = Math.max(...clean, 1);
  const d = clean
    .map((v, i) => {
      const x = (i / (clean.length - 1)) * w;
      const y = h - (v / max) * (h - 4) - 2;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" />
    </svg>
  );
}
