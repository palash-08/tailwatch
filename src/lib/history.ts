import type { HistoryPoint, RangeKey } from "./types";

export const CLIENT_MAX_POINTS = 9000;

export function rangeWindowMs(range: RangeKey): number {
  if (range === "15m") return 15 * 60_000;
  if (range === "6h") return 6 * 60 * 60_000;
  if (range === "24h") return 24 * 60 * 60_000;
  return 60 * 60_000;
}

export function appendHistoryPoint(
  series: HistoryPoint[],
  point: HistoryPoint,
  range: RangeKey,
  now = point.t,
): HistoryPoint[] {
  const last = series[series.length - 1];
  if (last && last.t >= point.t) return series;
  const cutoff = now - rangeWindowMs(range);
  return [...series, point].filter((p) => p.t >= cutoff).slice(-CLIENT_MAX_POINTS);
}
