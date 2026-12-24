import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FleetSnapshot, HistoryPoint, NodeSnapshot } from "./types.js";

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const MAX_POINTS = 9000;

export class HistoryStore {
  private points = new Map<string, HistoryPoint[]>();
  private lastPersist = 0;

  constructor(private readonly path: string | null) {
    this.load();
  }

  load(): void {
    if (!this.path || !existsSync(this.path)) return;
    try {
      const raw = JSON.parse(readFileSync(this.path, "utf8")) as Record<string, HistoryPoint[]>;
      for (const [id, series] of Object.entries(raw)) {
        this.points.set(id, Array.isArray(series) ? series.filter(isPoint) : []);
      }
      this.prune(Date.now());
    } catch {
      // Corrupt history should not block startup.
    }
  }

  record(snapshot: FleetSnapshot): void {
    const parsed = Date.parse(snapshot.generatedAt);
    const t = Number.isFinite(parsed) ? parsed : Date.now();
    for (const node of snapshot.nodes) {
      if (node.kind === "android") continue;
      const series = this.points.get(node.id) ?? [];
      const last = series[series.length - 1];
      const stamp = last && t <= last.t ? last.t + 1 : t;
      series.push(pointFromNode(node, stamp));
      this.points.set(node.id, series);
    }
    this.prune(Math.max(t, Date.now()));
    this.maybePersist(Date.now());
  }

  range(nodeId: string, sinceMs: number): HistoryPoint[] {
    const series = this.points.get(nodeId) ?? [];
    return series.filter((p) => p.t >= sinceMs);
  }

  seed(nodeId: string, series: HistoryPoint[]): void {
    this.points.set(nodeId, series.filter(isPoint).slice(-MAX_POINTS));
  }

  retain(ids: Iterable<string>): void {
    const keep = new Set(ids);
    for (const id of [...this.points.keys()]) {
      if (!keep.has(id)) this.points.delete(id);
    }
  }

  clear(): void {
    this.points.clear();
    this.lastPersist = 0;
  }

  size(nodeId: string): number {
    return this.points.get(nodeId)?.length ?? 0;
  }

  private prune(now: number): void {
    const cutoff = now - MAX_AGE_MS;
    for (const [id, series] of this.points) {
      const next = series.filter((p) => p.t >= cutoff).slice(-MAX_POINTS);
      this.points.set(id, next);
    }
  }

  private maybePersist(now: number): void {
    if (!this.path) return;
    if (now - this.lastPersist < 30_000) return;
    this.lastPersist = now;
    mkdirSync(dirname(this.path), { recursive: true });
    const payload: Record<string, HistoryPoint[]> = {};
    for (const [id, series] of this.points) payload[id] = series;
    writeFileSync(this.path, JSON.stringify(payload));
  }
}

function isPoint(p: HistoryPoint): boolean {
  return Boolean(p) && Number.isFinite(p.t);
}

function pointFromNode(node: NodeSnapshot, t: number): HistoryPoint {
  const m = node.status === "offline" ? null : node.metrics;
  const memPct = m && m.memTotalBytes > 0 ? (m.memUsedBytes / m.memTotalBytes) * 100 : null;
  return {
    t,
    cpuPct: m && Number.isFinite(m.cpuPct) ? m.cpuPct : null,
    memPct: memPct != null && Number.isFinite(memPct) ? memPct : null,
    tempC: m?.tempC != null && Number.isFinite(m.tempC) ? m.tempC : null,
    rxMbps: m && Number.isFinite(m.rxMbps) ? m.rxMbps : null,
    txMbps: m && Number.isFinite(m.txMbps) ? m.txMbps : null,
    load1: m && Number.isFinite(m.load1) ? m.load1 : null,
    gpuUtilPct: m?.gpu && Number.isFinite(m.gpu.utilPct) ? m.gpu.utilPct : null,
  };
}
