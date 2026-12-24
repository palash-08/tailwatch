import type {
  AppConfig,
  DockerContainer,
  FleetSnapshot,
  HistoryPoint,
  LinuxMetrics,
  NodeConfig,
  NodeSnapshot,
  ProcessInfo,
  TailscalePeer,
} from "../types.js";

interface DemoHost {
  cores: number;
  memGiB: number;
  diskGiB: number;
  os: string;
  kernel: string;
  baseCpu: number;
  baseMem: number;
  baseTemp: number;
  gpu?: { name: string; memTotalMiB: number };
  services: string[];
  containers: string[];
  mounts: string[];
  uptimeSec: number;
  ipv4: string;
  client: string;
  androidOs?: string;
}

const HOSTS: Record<string, DemoHost> = {
  omen: {
    cores: 16,
    memGiB: 32,
    diskGiB: 1024,
    os: "Omarchy Linux",
    kernel: "Linux 6.12.8-arch1-1",
    baseCpu: 18,
    baseMem: 46,
    baseTemp: 58,
    gpu: { name: "NVIDIA GeForce RTX 4050 Laptop GPU", memTotalMiB: 6144 },
    services: ["docker", "sshd"],
    containers: [],
    mounts: ["/", "/home"],
    uptimeSec: 86400 * 3 + 14220,
    ipv4: "100.64.12.21",
    client: "1.84.0",
  },
  oracle: {
    cores: 4,
    memGiB: 24,
    diskGiB: 200,
    os: "Ubuntu 24.04.2 LTS",
    kernel: "Linux 6.8.0-1024-oracle",
    baseCpu: 22,
    baseMem: 41,
    baseTemp: 47,
    services: ["nginx", "docker", "t3-code", "openbot"],
    containers: ["openbot", "t3-code", "caddy"],
    mounts: ["/", "/var/lib/docker"],
    uptimeSec: 86400 * 41 + 3600,
    ipv4: "100.64.12.8",
    client: "1.84.0",
  },
  aws: {
    cores: 2,
    memGiB: 4,
    diskGiB: 40,
    os: "Ubuntu 24.04.2 LTS",
    kernel: "Linux 6.8.0-1021-aws",
    baseCpu: 14,
    baseMem: 52,
    baseTemp: 44,
    services: ["docker", "t3-code"],
    containers: ["t3-code"],
    mounts: ["/"],
    uptimeSec: 86400 * 18 + 7200,
    ipv4: "100.64.12.14",
    client: "1.82.5",
  },
  rpi: {
    cores: 4,
    memGiB: 2,
    diskGiB: 64,
    os: "Raspberry Pi OS Lite (64-bit)",
    kernel: "Linux 6.6.51+rpt-rpi-v8",
    baseCpu: 11,
    baseMem: 38,
    baseTemp: 49,
    services: ["docker", "ssh"],
    containers: ["pihole", "watchtower"],
    mounts: ["/", "/mnt/data"],
    uptimeSec: 86400 * 9 + 5400,
    ipv4: "100.64.12.33",
    client: "1.80.3",
  },
  oneplus: {
    cores: 0,
    memGiB: 0,
    diskGiB: 0,
    os: "Android 15",
    kernel: "",
    baseCpu: 0,
    baseMem: 0,
    baseTemp: 0,
    services: [],
    containers: [],
    mounts: [],
    uptimeSec: 0,
    ipv4: "100.64.12.41",
    client: "1.84.0",
    androidOs: "Android 15",
  },
  galaxy: {
    cores: 0,
    memGiB: 0,
    diskGiB: 0,
    os: "Android 14",
    kernel: "",
    baseCpu: 0,
    baseMem: 0,
    baseTemp: 0,
    services: [],
    containers: [],
    mounts: [],
    uptimeSec: 0,
    ipv4: "100.64.12.42",
    client: "1.78.1",
    androidOs: "Android 14",
  },
};

function wave(t: number, period: number, amp: number, phase = 0): number {
  return Math.sin((t / period) * Math.PI * 2 + phase) * amp;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function linuxMetrics(id: string, host: DemoHost, now: number): LinuxMetrics {
  const t = now / 1000;
  const cpu = clamp(host.baseCpu + wave(t, 37, 9, id.length) + wave(t, 11, 4), 2, 96);
  const memPct = clamp(host.baseMem + wave(t, 53, 4, 1.2), 8, 94);
  const memTotal = host.memGiB * 1024 ** 3;
  const memUsed = memTotal * (memPct / 100);
  const temp = host.baseTemp + wave(t, 41, 3.4) + cpu * 0.08;
  const rx = clamp(1.2 + wave(t, 9, 0.8) + cpu / 40, 0.05, 80);
  const tx = clamp(0.6 + wave(t, 13, 0.5) + cpu / 70, 0.02, 40);
  const gpuUtil = host.gpu ? clamp(12 + wave(t, 17, 10) + cpu * 0.3, 0, 99) : 0;

  const disks = host.mounts.map((mount, i) => {
    const total = (i === 0 ? host.diskGiB : Math.max(16, host.diskGiB / 2)) * 1024 ** 3;
    const usedPct = clamp(38 + i * 11 + wave(t, 200, 1.2), 10, 92);
    const used = total * (usedPct / 100);
    return {
      mount,
      fs: i === 0 ? "/dev/nvme0n1p2" : "/dev/nvme0n1p3",
      totalBytes: total,
      usedBytes: used,
      availBytes: total - used,
    };
  });

  const containers: DockerContainer[] = host.containers.map((name, i) => ({
    name,
    cpuPct: clamp(1.4 + i * 0.8 + wave(t, 15, 0.6), 0.1, 40),
    memBytes: (80 + i * 46) * 1024 ** 2,
    memLimitBytes: host.memGiB * 1024 ** 3,
  }));

  const processes: ProcessInfo[] = [
    { pid: 1422, cpuPct: clamp(cpu * 0.28, 0.4, 40), memPct: 4.2, comm: id === "omen" ? "Hyprland" : "node" },
    { pid: 1880, cpuPct: clamp(cpu * 0.16, 0.2, 20), memPct: 2.1, comm: "dockerd" },
    { pid: 2104, cpuPct: clamp(cpu * 0.11, 0.1, 12), memPct: 1.6, comm: id === "oracle" ? "nginx" : "containerd" },
    { pid: 2441, cpuPct: 1.2, memPct: 0.8, comm: "tailscaled" },
    { pid: 980, cpuPct: 0.4, memPct: 0.3, comm: "sshd" },
  ];

  return {
    cpuPct: cpu,
    cores: host.cores,
    load1: clamp((cpu / 100) * host.cores * 0.85, 0.05, host.cores * 1.4),
    load5: clamp((cpu / 100) * host.cores * 0.7, 0.05, host.cores),
    load15: clamp((cpu / 100) * host.cores * 0.6, 0.04, host.cores),
    memTotalBytes: memTotal,
    memUsedBytes: memUsed,
    memAvailBytes: memTotal - memUsed,
    swapTotalBytes: host.memGiB <= 2 ? 1024 ** 3 : 4 * 1024 ** 3,
    swapUsedBytes: host.memGiB <= 2 ? 180 * 1024 ** 2 : 64 * 1024 ** 2,
    disks,
    tempC: temp,
    net: [
      {
        name: id === "rpi" ? "eth0" : "tailscale0",
        rxBytes: 8_000_000_000,
        txBytes: 3_000_000_000,
        rxMbps: rx,
        txMbps: tx,
      },
    ],
    rxMbps: rx,
    txMbps: tx,
    uptimeSec: host.uptimeSec + Math.floor((now / 1000) % 86400),
    os: host.os,
    kernel: host.kernel,
    hostname: id,
    services: host.services.map((name) => ({ name, state: "active" })),
    containers,
    processes,
    gpu: host.gpu
      ? {
          name: host.gpu.name,
          utilPct: gpuUtil,
          memUsedMiB: Math.round(900 + gpuUtil * 18),
          memTotalMiB: host.gpu.memTotalMiB,
          tempC: 52 + gpuUtil * 0.18,
        }
      : null,
  };
}

function peerFor(node: NodeConfig, host: DemoHost, now: number, online: boolean): TailscalePeer {
  return {
    online,
    lastSeen: online ? new Date(now).toISOString() : new Date(now - 1000 * 60 * 47).toISOString(),
    ipv4: host.ipv4,
    ipv6: `fd7a:115c:a1e0::${node.id.length}${host.ipv4.split(".").pop()}`,
    os: node.kind === "android" ? host.androidOs ?? "Android" : "linux",
    clientVersion: host.client,
    path: node.id === "galaxy" ? "derp" : "direct",
    relay: node.id === "galaxy" ? "blr" : null,
    pingMs: online ? (node.id === "galaxy" ? 48 + (now % 7) : 6 + (now % 5) + node.id.length) : null,
    hostname: node.tailscaleName ?? node.id,
  };
}

export function demoSnapshot(config: AppConfig, now = Date.now()): FleetSnapshot {
  const nodes: NodeSnapshot[] = config.nodes.map((node) => {
    const host = HOSTS[node.id] ?? HOSTS.oracle;
    const online = true;
    const metrics = node.kind === "linux" ? linuxMetrics(node.id, host, now) : null;
    return {
      id: node.id,
      name: node.name,
      shortName: node.shortName,
      kind: node.kind,
      color: node.color,
      subtitle: node.subtitle,
      status: online ? "online" : "offline",
      lastSeen: new Date(now).toISOString(),
      error: null,
      tailscale: peerFor(node, host, now, online),
      metrics,
    };
  });

  return {
    generatedAt: new Date(now).toISOString(),
    demo: true,
    privacy: config.publicRedactIps,
    admin: false,
    pollIntervalMs: config.pollIntervalMs,
    locationLabel: config.locationLabel,
    timezone: config.timezone,
    onlineCount: nodes.filter((n) => n.status === "online").length,
    nodeCount: nodes.length,
    nodes,
  };
}

export function seedDemoHistory(config: AppConfig, now = Date.now()): Record<string, HistoryPoint[]> {
  const out: Record<string, HistoryPoint[]> = {};
  const step = 30_000;
  const start = now - 24 * 60 * 60 * 1000;
  for (const node of config.nodes) {
    if (node.kind !== "linux") {
      out[node.id] = [];
      continue;
    }
    const series: HistoryPoint[] = [];
    for (let t = start; t <= now; t += step) {
      const snap = demoSnapshot(config, t).nodes.find((n) => n.id === node.id);
      const m = snap?.metrics;
      series.push({
        t,
        cpuPct: m?.cpuPct ?? null,
        memPct: m && m.memTotalBytes ? (m.memUsedBytes / m.memTotalBytes) * 100 : null,
        tempC: m?.tempC ?? null,
        rxMbps: m?.rxMbps ?? null,
        txMbps: m?.txMbps ?? null,
        load1: m?.load1 ?? null,
        gpuUtilPct: m?.gpu?.utilPct ?? null,
      });
    }
    out[node.id] = series;
  }
  return out;
}
