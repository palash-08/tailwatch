import type { FleetSnapshot, HistoryPoint, NodeSnapshot, RangeKey } from "./types";

const NODES: Array<Pick<NodeSnapshot, "id" | "name" | "shortName" | "kind" | "color" | "subtitle">> = [
  { id: "omen", name: "HP Omen PC", shortName: "PC", kind: "linux", color: "#d6adf2", subtitle: "Omarchy · Ryzen 7 7840HS · RTX 4050" },
  { id: "oracle", name: "Oracle Cloud VM", shortName: "Oracle", kind: "linux", color: "#61c985", subtitle: "Prod · T3 Code · OpenBot · palash.pro" },
  { id: "aws", name: "AWS VM", shortName: "AWS", kind: "linux", color: "#e3b866", subtitle: "Compute · T3 Code" },
  { id: "rpi", name: "Raspberry Pi 4", shortName: "RPi 4", kind: "linux", color: "#8fd4a4", subtitle: "RPi 4B 2GB · Mini Projects" },
  { id: "oneplus", name: "OnePlus 12", shortName: "OnePlus", kind: "android", color: "#74b9ff", subtitle: "Tailscale Status Only" },
  { id: "galaxy", name: "Galaxy S22", shortName: "Galaxy", kind: "android", color: "#ee9a7d", subtitle: "Tailscale Status Only" },
];

function hash32(n: number): number {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function walk(id: string, t: number, base: number, min: number, max: number, vol: number): number {
  const bucket = Math.floor(t / 15000);
  let v = base;
  const seed = seedOf(id);
  const start = bucket - 80;
  for (let b = start; b <= bucket; b += 1) {
    const r = hash32(seed ^ b * 374761393);
    v += (base - v) * 0.22 + (r - 0.5) * vol * 2;
    if (b % 31 === 0 && r > 0.55) v += vol * 4;
    v = Math.max(min, Math.min(max, v));
  }
  return v;
}

function linux(id: string, now: number) {
  const spec: Record<string, { cores: number; mem: number; disk: number; cpu: number; ram: number; temp: number; os: string; min: number; max: number; vol: number }> = {
    omen: { cores: 16, mem: 32, disk: 1024, cpu: 16, ram: 47, temp: 54, os: "Omarchy Linux", min: 6, max: 92, vol: 4.2 },
    oracle: { cores: 4, mem: 24, disk: 200, cpu: 24, ram: 42, temp: 46, os: "Ubuntu 24.04.2 LTS", min: 16, max: 38, vol: 1.6 },
    aws: { cores: 2, mem: 4, disk: 40, cpu: 18, ram: 53, temp: 43, os: "Ubuntu 24.04.2 LTS", min: 8, max: 62, vol: 2.4 },
    rpi: { cores: 4, mem: 2, disk: 64, cpu: 6.4, ram: 41, temp: 48, os: "Raspberry Pi OS Lite (64-bit)", min: 3.5, max: 18, vol: 0.7 },
  };
  const s = spec[id] ?? spec.oracle;
  const cpu = walk(id, now, s.cpu, s.min, s.max, s.vol);
  const ram = walk(`${id}-mem`, now, s.ram, s.ram - 8, s.ram + 10, 0.5);
  const memTotal = s.mem * 1024 ** 3;
  const memUsed = memTotal * (ram / 100);
  const diskTotal = s.disk * 1024 ** 3;
  return {
    cpuPct: cpu,
    cores: s.cores,
    load1: (cpu / 100) * s.cores * 0.8,
    load5: (cpu / 100) * s.cores * 0.7,
    load15: (cpu / 100) * s.cores * 0.6,
    memTotalBytes: memTotal,
    memUsedBytes: memUsed,
    memAvailBytes: memTotal - memUsed,
    swapTotalBytes: 2 * 1024 ** 3,
    swapUsedBytes: 80 * 1024 ** 2,
    disks: [{ mount: "/", fs: "/dev/root", totalBytes: diskTotal, usedBytes: diskTotal * 0.42, availBytes: diskTotal * 0.58 }],
    tempC: s.temp + cpu * 0.08,
    net: [],
    rxMbps: 0.4 + cpu / 30,
    txMbps: 0.2 + cpu / 55,
    uptimeSec: 86400 * 4,
    os: s.os,
    kernel: "Linux",
    services: (id === "oracle" ? ["nginx", "docker", "t3-code", "openbot"] : ["docker"]).map((name) => ({ name, state: "active" })),
    containers: id === "oracle" ? [{ name: "openbot", cpuPct: 2.1, memBytes: 180 * 1024 ** 2, memLimitBytes: memTotal }] : [],
    processes: [{ pid: 1422, cpuPct: cpu * 0.2, memPct: 3.1, comm: "node" }],
    gpu: id === "omen" ? { name: "NVIDIA GeForce RTX 4050 Laptop GPU", utilPct: 8 + cpu * 0.5, memUsedMiB: 1400, memTotalMiB: 6144, tempC: 61 } : null,
  };
}

export function clientDemoSnapshot(now = Date.now()): FleetSnapshot {
  const nodes: NodeSnapshot[] = NODES.map((n, i) => ({
    ...n,
    status: "online",
    lastSeen: new Date(now).toISOString(),
    error: null,
    tailscale: {
      online: true,
      lastSeen: new Date(now).toISOString(),
      ipv4: `100.64.x.x`,
      ipv6: null,
      os: n.kind === "android" ? (n.id === "oneplus" ? "Android 15" : "Android 14") : "linux",
      clientVersion: n.id === "galaxy" ? "1.78.1" : "1.84.0",
      path: n.id === "galaxy" ? "derp" : "direct",
      relay: n.id === "galaxy" ? "blr" : null,
      pingMs: n.id === "galaxy" ? 48 : 8 + i,
    },
    metrics: n.kind === "linux" ? linux(n.id, now) : null,
  }));
  return {
    generatedAt: new Date(now).toISOString(),
    demo: true,
    privacy: true,
    admin: false,
    pollIntervalMs: 10000,
    locationLabel: "Trichy",
    timezone: "Asia/Kolkata",
    onlineCount: 6,
    nodeCount: 6,
    nodes,
  };
}

export function clientDemoHistory(id: string, range: RangeKey, now = Date.now()): HistoryPoint[] {
  const windowMs = range === "15m" ? 15 * 60_000 : range === "6h" ? 6 * 3600_000 : range === "24h" ? 24 * 3600_000 : 3600_000;
  const step = range === "24h" ? 120_000 : 30_000;
  const out: HistoryPoint[] = [];
  for (let t = now - windowMs; t <= now; t += step) {
    const m = linux(id, t);
    out.push({
      t,
      cpuPct: m.cpuPct,
      memPct: (m.memUsedBytes / m.memTotalBytes) * 100,
      tempC: m.tempC,
      rxMbps: m.rxMbps,
      txMbps: m.txMbps,
      load1: m.load1,
      gpuUtilPct: m.gpu?.utilPct ?? null,
    });
  }
  return out;
}
