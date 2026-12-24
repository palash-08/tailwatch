import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { demoSnapshot, seedDemoHistory } from "../server/collectors/demo.ts";
import { seriesLooksPeriodic, workloadAt } from "../server/collectors/workload.ts";
import { HistoryStore, MAX_AGE_MS, MAX_POINTS } from "../server/store.ts";
import { appendHistoryPoint } from "../src/lib/history.ts";
import { loadConfig } from "../server/config.ts";
import type { FleetSnapshot } from "../server/types.ts";

process.env.MACHINES_PATH = "/tmp/tailwatch-missing-machines.json";

describe("demo workload", () => {
  test("stays inside per-host bounds and is not a sine wave", () => {
    const now = Date.now();
    const omen: number[] = [];
    const rpi: number[] = [];
    const oracle: number[] = [];
    for (let i = 0; i < 240; i += 1) {
      const t = now - (240 - i) * 30_000;
      omen.push(workloadAt("omen", t).cpuPct);
      rpi.push(workloadAt("rpi", t).cpuPct);
      oracle.push(workloadAt("oracle", t).cpuPct);
    }
    assert.ok(Math.min(...rpi) >= 3.5 && Math.max(...rpi) <= 18);
    assert.ok(Math.min(...oracle) >= 16 && Math.max(...oracle) <= 38);
    assert.ok(Math.max(...omen) - Math.min(...omen) > 8);
    assert.equal(seriesLooksPeriodic(omen), false);
    assert.equal(seriesLooksPeriodic(oracle), false);
  });

  test("seeded history covers 24h for linux nodes", () => {
    const config = loadConfig();
    const seeded = seedDemoHistory(config);
    assert.ok((seeded.omen?.length ?? 0) > 2000);
    assert.equal(seeded.oneplus?.length, 0);
    const snap = demoSnapshot(config);
    assert.equal(snap.nodes.length, 6);
    assert.equal(snap.nodes.find((n) => n.id === "oneplus")?.metrics, null);
  });
});

describe("history store", () => {
  test("keeps timestamps monotonic and memory bounded", () => {
    const store = new HistoryStore(null);
    const base: FleetSnapshot = demoSnapshot(loadConfig(), Date.now());
    store.record(base);
    store.record({ ...base, generatedAt: new Date(Date.now() - 60_000).toISOString() });
    const points = store.range("omen", 0);
    assert.equal(points.length, 2);
    assert.ok(points[1]!.t > points[0]!.t);

    for (let i = 0; i < MAX_POINTS + 50; i += 1) {
      store.record({ ...base, generatedAt: new Date(Date.now() + i * 1000).toISOString() });
    }
    assert.ok(store.size("omen") <= MAX_POINTS);
    assert.equal(store.size("oneplus"), 0);
  });

  test("drops points older than 24h", () => {
    const store = new HistoryStore(null);
    const now = Date.now();
    const base: FleetSnapshot = demoSnapshot(loadConfig(), now);
    store.seed("omen", [
      {
        t: now - MAX_AGE_MS - 60_000,
        cpuPct: 10,
        memPct: 10,
        tempC: 40,
        rxMbps: 0,
        txMbps: 0,
        load1: 0.1,
        gpuUtilPct: null,
      },
    ]);
    store.record({ ...base, generatedAt: new Date(now).toISOString() });
    const points = store.range("omen", 0);
    assert.ok(points.every((p) => p.t >= now - MAX_AGE_MS));
  });
});

describe("client history", () => {
  test("stays monotonic and bounded to the selected range", () => {
    const first = appendHistoryPoint([], { t: 1_000, cpuPct: 10, memPct: 10, tempC: 40, rxMbps: 0, txMbps: 0, load1: 0.1, gpuUtilPct: null }, "15m", 1_000);
    const skipped = appendHistoryPoint(first, { t: 900, cpuPct: 11, memPct: 10, tempC: 40, rxMbps: 0, txMbps: 0, load1: 0.1, gpuUtilPct: null }, "15m", 1_000);
    assert.equal(skipped.length, 1);
    const later = appendHistoryPoint(first, { t: 1_000 + 16 * 60_000, cpuPct: 12, memPct: 10, tempC: 40, rxMbps: 0, txMbps: 0, load1: 0.1, gpuUtilPct: null }, "15m", 1_000 + 16 * 60_000);
    assert.equal(later.length, 1);
    assert.equal(later[0]?.cpuPct, 12);
  });
});
