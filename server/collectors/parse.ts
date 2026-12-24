import type {
  DiskMount,
  DockerContainer,
  GpuStats,
  LinuxMetrics,
  NetIface,
  ProcessInfo,
  ServiceState,
} from "../types.js";

function sections(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = raw.split(/^==([A-Z0-9]+)==$/m);
  for (let i = 1; i < parts.length; i += 2) {
    out[parts[i]] = (parts[i + 1] ?? "").trim();
  }
  return out;
}

function cpuTimes(line: string): { idle: number; total: number } | null {
  const nums = line.trim().split(/\s+/).map(Number);
  if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null;
  const idle = (nums[3] ?? 0) + (nums[4] ?? 0);
  const total = nums.reduce((a, b) => a + b, 0);
  return { idle, total };
}

function parseMemUsage(raw: string): { used: number; limit: number } {
  const [usedRaw, limitRaw] = raw.split("/").map((s) => s.trim());
  return { used: parseSize(usedRaw ?? "0"), limit: parseSize(limitRaw ?? "0") };
}

function parseSize(raw: string): number {
  const m = raw.trim().match(/^([\d.]+)\s*([KMGT]i?B)?$/i);
  if (!m) return 0;
  const n = Number(m[1]);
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
  return n * (mul[unit] ?? 1);
}

function pickTemp(block: string): number | null {
  const rows = block
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [type, raw] = line.split(/\s+/);
      const value = Number(raw);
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
  const s = sections(raw);
  const a = cpuTimes(s.CPU0 ?? "");
  const b = cpuTimes(s.CPU1 ?? "");
  let cpuPct = 0;
  if (a && b && b.total > a.total) {
    const idleDelta = b.idle - a.idle;
    const totalDelta = b.total - a.total;
    cpuPct = Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100));
  }

  const cores = Math.max(1, Number((s.NPROC ?? "1").trim()) || 1);
  const loadParts = (s.LOAD ?? "0 0 0").trim().split(/\s+/);
  const memParts = (s.MEM ?? "0 0 0 0").trim().split(/\s+/).map(Number);
  const memTotalKiB = memParts[0] ?? 0;
  const memAvailKiB = memParts[1] ?? 0;
  const swapTotalKiB = memParts[2] ?? 0;
  const swapFreeKiB = memParts[3] ?? 0;
  const memTotalBytes = memTotalKiB * 1024;
  const memAvailBytes = memAvailKiB * 1024;
  const swapTotalBytes = swapTotalKiB * 1024;
  const swapUsedBytes = Math.max(0, (swapTotalKiB - swapFreeKiB) * 1024);

  const disks: DiskMount[] = (s.DISK ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\s+/);
      const mount = parts.slice(4).join(" ") || parts[4] || "/";
      return {
        fs: parts[0] ?? "",
        totalBytes: Number(parts[1]) || 0,
        usedBytes: Number(parts[2]) || 0,
        availBytes: Number(parts[3]) || 0,
        mount,
      };
    })
    .filter((d) => d.totalBytes > 0 && !d.fs.startsWith("tmpfs") && d.mount !== "/dev");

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
    const rx = Number(parts[1]) || 0;
    const tx = Number(parts[2]) || 0;
    nextIfaces[name] = { rx, tx };
    let ifaceRx = 0;
    let ifaceTx = 0;
    const prev = prevNet?.ifaces[name];
    if (prev && dt > 0) {
      ifaceRx = Math.max(0, ((rx - prev.rx) * 8) / dt / 1_000_000);
      ifaceTx = Math.max(0, ((tx - prev.tx) * 8) / dt / 1_000_000);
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
    });

  const containers: DockerContainer[] = (s.DOCKER ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, cpu, mem] = line.split("|");
      const usage = parseMemUsage(mem ?? "0 / 0");
      return {
        name: name ?? "container",
        cpuPct: Number(String(cpu ?? "0").replace("%", "")) || 0,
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
        pid: Number(parts[0]) || 0,
        cpuPct: Number(parts[1]) || 0,
        memPct: Number(parts[2]) || 0,
        comm: parts.slice(3).join(" ") || "unknown",
      };
    });

  let gpu: GpuStats | null = null;
  const gpuLine = (s.GPU ?? "").split("\n").map((l) => l.trim()).find(Boolean);
  if (gpuLine) {
    const cols = gpuLine.split(",").map((c) => c.trim());
    if (cols.length >= 5) {
      gpu = {
        name: cols[0],
        utilPct: Number(cols[1]) || 0,
        memUsedMiB: Number(cols[2]) || 0,
        memTotalMiB: Number(cols[3]) || 0,
        tempC: Number(cols[4]) || 0,
      };
    }
  }

  const metrics: LinuxMetrics = {
    cpuPct,
    cores,
    load1: Number(loadParts[0]) || 0,
    load5: Number(loadParts[1]) || 0,
    load15: Number(loadParts[2]) || 0,
    memTotalBytes,
    memUsedBytes: Math.max(0, memTotalBytes - memAvailBytes),
    memAvailBytes,
    swapTotalBytes,
    swapUsedBytes,
    disks,
    tempC: pickTemp(s.TEMP ?? ""),
    net,
    rxMbps,
    txMbps,
    uptimeSec: Number((s.UPTIME ?? "0").trim()) || 0,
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
