import { safeComm } from "../privacy.js";
import { clamp, finite } from "../safe.js";
import type {
  DiskMount,
  DockerContainer,
  GpuStats,
  LinuxMetrics,
  NetIface,
  ProcessInfo,
  ServiceState,
} from "../types.js";

const SKIP_FS = /^(tmpfs|devtmpfs|overlay|squashfs|efivarfs|shm|udev|none|nsfs|cgroup2?|proc|sysfs|devpts|securityfs|pstore|bpf|tracefs|debugfs|fusectl|configfs|mqueue|hugetlbfs|rpc_pipefs)$/i;
const SKIP_MOUNT = /^\/(dev|proc|sys|run|snap)(\/|$)/;

function sections(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = raw.split(/^==([A-Z0-9]+)==$/m);
  for (let i = 1; i < parts.length; i += 2) {
    out[parts[i]] = (parts[i + 1] ?? "").trim();
  }
  return out;
}

function cpuTimes(line: string): { idle: number; total: number } | null {
  const nums = line
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => finite(n, Number.NaN));
  if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null;
  const idle = (nums[3] ?? 0) + (nums[4] ?? 0);
  const total = nums.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  return { idle, total };
}

function parseMemUsage(raw: string): { used: number; limit: number } {
  const [usedRaw, limitRaw] = raw.split("/").map((s) => s.trim());
  return { used: parseSize(usedRaw ?? "0"), limit: parseSize(limitRaw ?? "0") };
}

function parseSize(raw: string): number {
  const m = raw.trim().match(/^([\d.]+)\s*([KMGT]i?B)?$/i);
  if (!m) return 0;
  const n = finite(m[1], 0);
  const unit = (m[2] ?? "B").toUpperCase();
  const mul: Record<string, number> = {
    B: 1,
    KB: 1000,
    KIB: 1024,
    MB: 1000 ** 2,
    MIB: 1024 ** 2,
    GB: 1000 ** 3,
    GIB: 1024 ** 3,
    TB: 1000 ** 4,
    TIB: 1024 ** 4,
  };
  return finite(n * (mul[unit] ?? 1), 0);
}

function pickTemp(block: string): number | null {
  const rows = block
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [type, raw] = line.split(/\s+/);
      const value = finite(raw, Number.NaN);
      const c = value > 200 ? value / 1000 : value;
      return { type: (type ?? "").toLowerCase(), c };
    })
    .filter((r) => Number.isFinite(r.c) && r.c > 0 && r.c < 125);

  if (rows.length === 0) return null;
  const preferred = rows.find((r) =>
    /(cpu|soc|x86_pkg|k10temp|coretemp|bcm|cpu-thermal)/.test(r.type),
  );
  return (preferred ?? rows[0]).c;
}

export interface PrevNet {
  at: number;
  ifaces: Record<string, { rx: number; tx: number }>;
}

export function parseProbe(
  raw: string,
  prevNet: PrevNet | null,
  now = Date.now(),
): { metrics: LinuxMetrics; nextNet: PrevNet } {
  const s = sections(typeof raw === "string" ? raw : "");
  const a = cpuTimes(s.CPU0 ?? "");
  const b = cpuTimes(s.CPU1 ?? "");
  let cpuPct = 0;
  if (a && b && b.total > a.total) {
    const idleDelta = b.idle - a.idle;
    const totalDelta = b.total - a.total;
    if (totalDelta > 0) cpuPct = clamp((1 - idleDelta / totalDelta) * 100, 0, 100);
  }

  const cores = Math.max(1, Math.trunc(finite((s.NPROC ?? "1").trim(), 1)));
  const loadParts = (s.LOAD ?? "0 0 0").trim().split(/\s+/);
  const memParts = (s.MEM ?? "0 0 0 0").trim().split(/\s+/).map((n) => finite(n, 0));
  const memTotalKiB = Math.max(0, memParts[0] ?? 0);
  const memAvailKiB = Math.max(0, memParts[1] ?? 0);
  const swapTotalKiB = Math.max(0, memParts[2] ?? 0);
  const swapFreeKiB = Math.max(0, memParts[3] ?? 0);
  const memTotalBytes = memTotalKiB * 1024;
  const memAvailBytes = Math.min(memTotalBytes, memAvailKiB * 1024);
  const swapTotalBytes = swapTotalKiB * 1024;
  const swapUsedBytes = Math.max(0, (swapTotalKiB - swapFreeKiB) * 1024);

  const disks: DiskMount[] = (s.DISK ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\s+/);
      const mount = parts.slice(4).join(" ") || "/";
      return {
        fs: parts[0] ?? "",
        totalBytes: Math.max(0, finite(parts[1], 0)),
        usedBytes: Math.max(0, finite(parts[2], 0)),
        availBytes: Math.max(0, finite(parts[3], 0)),
        mount,
      };
    })
    .filter((d) => d.totalBytes > 0 && !SKIP_FS.test(d.fs) && !SKIP_MOUNT.test(d.mount));

  const nextIfaces: Record<string, { rx: number; tx: number }> = {};
  const net: NetIface[] = [];
  let rxMbps = 0;
  let txMbps = 0;
  const dt = prevNet ? Math.max(0.2, (now - prevNet.at) / 1000) : 0;

  for (const line of (s.NET ?? "").split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const name = parts[0];
    if (!name || name === "lo") continue;
    const rx = Math.max(0, finite(parts[1], 0));
    const tx = Math.max(0, finite(parts[2], 0));
    nextIfaces[name] = { rx, tx };
    let ifaceRx = 0;
    let ifaceTx = 0;
    const prev = prevNet?.ifaces[name];
    if (prev && dt > 0) {
      ifaceRx = Math.max(0, ((rx - prev.rx) * 8) / dt / 1_000_000);
      ifaceTx = Math.max(0, ((tx - prev.tx) * 8) / dt / 1_000_000);
      if (!Number.isFinite(ifaceRx)) ifaceRx = 0;
      if (!Number.isFinite(ifaceTx)) ifaceTx = 0;
    }
    rxMbps += ifaceRx;
    txMbps += ifaceTx;
    net.push({ name, rxBytes: rx, txBytes: tx, rxMbps: ifaceRx, txMbps: ifaceTx });
  }

  const services: ServiceState[] = (s.SERVICES ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, state] = line.split(/\s+/);
      return { name: name ?? "", state: state ?? "unknown" };
    })
    .filter((s) => s.name);

  const containers: DockerContainer[] = (s.DOCKER ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, cpu, mem] = line.split("|");
      const usage = parseMemUsage(mem ?? "0 / 0");
      return {
        name: name ?? "container",
        cpuPct: clamp(finite(String(cpu ?? "0").replace("%", ""), 0), 0, 10_000),
        memBytes: usage.used,
        memLimitBytes: usage.limit,
      };
    });

  const processes: ProcessInfo[] = (s.PS ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((line) => {
      const parts = line.split(/\s+/);
      return {
        pid: Math.max(0, Math.trunc(finite(parts[0], 0))),
        cpuPct: clamp(finite(parts[1], 0), 0, 10_000),
        memPct: clamp(finite(parts[2], 0), 0, 100),
        comm: safeComm(parts.slice(3).join(" ")),
      };
    });

  let gpu: GpuStats | null = null;
  const gpuLine = (s.GPU ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  if (gpuLine && !/no devices|not found|failed/i.test(gpuLine)) {
    const cols = gpuLine.split(",").map((c) => c.trim());
    if (cols.length >= 5) {
      gpu = {
        name: cols[0] || "GPU",
        utilPct: clamp(finite(cols[1], 0), 0, 100),
        memUsedMiB: Math.max(0, finite(cols[2], 0)),
        memTotalMiB: Math.max(0, finite(cols[3], 0)),
        tempC: clamp(finite(cols[4], 0), 0, 125),
      };
    }
  }

  const metrics: LinuxMetrics = {
    cpuPct,
    cores,
    load1: clamp(finite(loadParts[0], 0), 0, 10_000),
    load5: clamp(finite(loadParts[1], 0), 0, 10_000),
    load15: clamp(finite(loadParts[2], 0), 0, 10_000),
    memTotalBytes,
    memUsedBytes: Math.max(0, memTotalBytes - memAvailBytes),
    memAvailBytes,
    swapTotalBytes,
    swapUsedBytes,
    disks,
    tempC: pickTemp(s.TEMP ?? ""),
    net,
    rxMbps: finite(rxMbps, 0),
    txMbps: finite(txMbps, 0),
    uptimeSec: Math.max(0, finite((s.UPTIME ?? "0").trim(), 0)),
    os: (s.OS ?? "Linux").trim() || "Linux",
    kernel: (s.KERNEL ?? "").trim(),
    hostname: (s.HOST ?? "").trim() || undefined,
    services,
    containers,
    processes,
    gpu,
  };

  return { metrics, nextNet: { at: now, ifaces: nextIfaces } };
}

export function metricsAreFinite(metrics: LinuxMetrics): boolean {
  const nums = [
    metrics.cpuPct,
    metrics.cores,
    metrics.load1,
    metrics.load5,
    metrics.load15,
    metrics.memTotalBytes,
    metrics.memUsedBytes,
    metrics.memAvailBytes,
    metrics.swapTotalBytes,
    metrics.swapUsedBytes,
    metrics.rxMbps,
    metrics.txMbps,
    metrics.uptimeSec,
    metrics.tempC ?? 0,
    metrics.gpu?.utilPct ?? 0,
    metrics.gpu?.memUsedMiB ?? 0,
    metrics.gpu?.memTotalMiB ?? 0,
    metrics.gpu?.tempC ?? 0,
    ...metrics.disks.flatMap((d) => [d.totalBytes, d.usedBytes, d.availBytes]),
    ...metrics.processes.flatMap((p) => [p.pid, p.cpuPct, p.memPct]),
    ...metrics.containers.flatMap((c) => [c.cpuPct, c.memBytes, c.memLimitBytes]),
  ];
  return nums.every((n) => Number.isFinite(n));
}
