import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FleetSnapshot, HistoryPoint, NodeSnapshot } from "./types.js";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_POINTS = 9000;

export class HistoryStore {
  private points = new Map<string, HistoryPoint[]>();
  private lastPersist = 0;

  constructor(private readonly path: string | null) {
    if (this.path && existsSync(this.path)) {
      try {
        const raw = JSON.parse(readFileSync(this.path, "utf8")) as Record<string, HistoryPoint[]>;
        for (const [id, series] of Object.entries(raw)) {
          this.points.set(id, Array.isArray(series) ? series : []);
        }
        this.prune(Date.now());
      } catch {
        // Corrupt history should not block startup.
      }
    }
  }

  record(snapshot: FleetSnapshot): void {
    const t = Date.parse(snapshot.generatedAt) || Date.now();
    for (const node of snapshot.nodes) {
      const series = this.points.get(node.id) ?? [];
      series.push(pointFromNode(node, t));
      this.points.set(node.id, series);
    }
    this.prune(t);
    this.maybePersist(t);
  }

  range(nodeId: string, sinceMs: number): HistoryPoint[] {
    const series = this.points.get(nodeId) ?? [];
    return series.filter((p) => p.t >= sinceMs);
  }

  seed(nodeId: string, series: HistoryPoint[]): void {
    if ((this.points.get(nodeId) ?? []).length > 0) return;
    this.points.set(nodeId, series);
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

function pointFromNode(node: NodeSnapshot, t: number): HistoryPoint {
  const m = node.metrics;
  const memPct =
    m && m.memTotalBytes > 0 ? (m.memUsedBytes / m.memTotalBytes) * 100 : null;
  return {
    t,
    cpuPct: m?.cpuPct ?? null,
    memPct,
    tempC: m?.tempC ?? null,
    rxMbps: m?.rxMbps ?? null,
    txMbps: m?.txMbps ?? null,
    load1: m?.load1 ?? null,
    gpuUtilPct: m?.gpu?.utilPct ?? null,
  };
}
