import { useMemo, useState } from "react";
import type { HistoryPoint } from "../lib/types";

const COLORS = ["#6d6aff", "#f8c735", "#b67aee", "#86a2a9", "#23bcb5", "#ee78ab"];

export function HistoryChart({
  series,
  labels,
  metric,
}: {
  series: Record<string, HistoryPoint[]>;
  labels: Record<string, string>;
  metric: "cpuPct" | "memPct";
}) {
  const [hover, setHover] = useState<{ x: number; y: number; t: number } | null>(null);
  const ids = Object.keys(series);
  const width = 640;
  const height = 220;
  const pad = { l: 34, r: 10, t: 12, b: 18 };

  const bounds = useMemo(() => {
    const times = ids.flatMap((id) => series[id].map((p) => p.t));
    const minT = Math.min(...times, Date.now() - 3600_000);
    const maxT = Math.max(...times, Date.now());
    return { minT, maxT: Math.max(maxT, minT + 1) };
  }, [ids, series]);

  function xOf(t: number) {
    return pad.l + ((t - bounds.minT) / (bounds.maxT - bounds.minT)) * (width - pad.l - pad.r);
  }
  function yOf(v: number) {
    return pad.t + (1 - v / 100) * (height - pad.t - pad.b);
  }

  function pathFor(id: string) {
    const pts = series[id].filter((p) => p[metric] != null);
    if (pts.length === 0) return "";
    return pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.t).toFixed(1)},${yOf(p[metric] ?? 0).toFixed(1)}`)
      .join(" ");
  }

  return (
    <div
      className="chart-wrap"
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * width;
        const t = bounds.minT + ((x - pad.l) / (width - pad.l - pad.r)) * (bounds.maxT - bounds.minT);
        setHover({ x: e.clientX - rect.left, y: e.clientY - rect.top, t });
      }}
    >
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="History chart">
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line
              x1={pad.l}
              x2={width - pad.r}
              y1={yOf(v)}
              y2={yOf(v)}
              stroke="#a5b3c526"
            />
            <text x={2} y={yOf(v) + 3} fill="#8e8e93" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {v}
            </text>
          </g>
        ))}
        {ids.map((id, i) => (
          <path key={id} d={pathFor(id)} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="1.8" />
        ))}
        {hover ? (
          <line
            x1={xOf(hover.t)}
            x2={xOf(hover.t)}
            y1={pad.t}
            y2={height - pad.b}
            stroke="#d3d2e694"
          />
        ) : null}
      </svg>
      {hover ? (
        <div className="chart-tip" style={{ left: Math.min(hover.x + 12, 420), top: 12 }}>
          {ids.map((id, i) => {
            const pts = series[id];
            const nearest = pts.reduce((best, p) => (Math.abs(p.t - hover.t) < Math.abs(best.t - hover.t) ? p : best), pts[0]);
            const value = nearest?.[metric];
            return (
              <div key={id}>
                <i style={{ background: COLORS[i % COLORS.length], width: 8, height: 8, display: "inline-block", borderRadius: 99, marginRight: 6 }} />
                {labels[id]} {value == null ? "—" : `${value.toFixed(0)}%`}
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
  if (values.length < 2) return <svg className="spark" viewBox={`0 0 ${w} ${h}`} />;
  const max = Math.max(...values, 1);
  const d = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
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
