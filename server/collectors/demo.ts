import { clamp } from "../safe.js";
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
import { resetWorkloadCache, workloadAt } from "./workload.js";

interface DemoHost {
  cores: number;
  memGiB: number;
  diskGiB: number;
  os: string;
  kernel: string;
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
    services: [],
    containers: [],
    mounts: [],
    uptimeSec: 0,
    ipv4: "100.64.12.42",
    client: "1.78.1",
    androidOs: "Android 14",
  },
};

function fallbackHost(node: NodeConfig): DemoHost {
  const n = [...node.id].reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 200;
  if (node.kind === "android") {
    return {
      cores: 0,
      memGiB: 0,
      diskGiB: 0,
      os: "Android",
      kernel: "",
      services: [],
      containers: [],
      mounts: [],
      uptimeSec: 0,
      ipv4: `100.64.20.${10 + n}`,
      client: "1.84.0",
      androidOs: "Android",
    };
  }
  return {
    cores: 4,
    memGiB: 8,
    diskGiB: 80,
    os: "Linux",
    kernel: "Linux 6.8.0",
    gpu: node.gpu ? { name: "NVIDIA GPU", memTotalMiB: 6144 } : undefined,
    services: node.services ?? ["docker"],
    containers: node.docker === false ? [] : ["app"],
    mounts: ["/"],
    uptimeSec: 86400 * 2,
    ipv4: `100.64.20.${10 + n}`,
    client: "1.84.0",
  };
}

function linuxMetrics(id: string, host: DemoHost, now: number): LinuxMetrics {
  const sample = workloadAt(id, now);
  const memTotal = host.memGiB * 1024 ** 3;
  const memUsed = memTotal * (sample.memPct / 100);
  const disks = host.mounts.map((mount, i) => {
    const total = (i === 0 ? host.diskGiB : Math.max(16, host.diskGiB / 2)) * 1024 ** 3;
    const usedPct = clamp(36 + i * 11, 10, 92);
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
    cpuPct: clamp(1.2 + i * 0.7 + sample.cpuPct * 0.04, 0.1, 40),
    memBytes: (80 + i * 46) * 1024 ** 2,
    memLimitBytes: host.memGiB * 1024 ** 3,
  }));

  const processes: ProcessInfo[] = [
    { pid: 1422, cpuPct: clamp(sample.cpuPct * 0.28, 0.4, 40), memPct: 4.2, comm: id === "omen" ? "Hyprland" : "node" },
    { pid: 1880, cpuPct: clamp(sample.cpuPct * 0.16, 0.2, 20), memPct: 2.1, comm: "dockerd" },
    { pid: 2104, cpuPct: clamp(sample.cpuPct * 0.11, 0.1, 12), memPct: 1.6, comm: id === "oracle" ? "nginx" : "containerd" },
    { pid: 2441, cpuPct: 1.2, memPct: 0.8, comm: "tailscaled" },
    { pid: 980, cpuPct: 0.4, memPct: 0.3, comm: "sshd" },
  ];

  return {
    cpuPct: sample.cpuPct,
    cores: host.cores,
    load1: clamp((sample.cpuPct / 100) * host.cores * 0.85, 0.05, host.cores * 1.4),
    load5: clamp((sample.cpuPct / 100) * host.cores * 0.7, 0.05, host.cores),
    load15: clamp((sample.cpuPct / 100) * host.cores * 0.6, 0.04, host.cores),
    memTotalBytes: memTotal,
    memUsedBytes: memUsed,
    memAvailBytes: memTotal - memUsed,
    swapTotalBytes: host.memGiB <= 2 ? 1024 ** 3 : 4 * 1024 ** 3,
    swapUsedBytes: host.memGiB <= 2 ? 180 * 1024 ** 2 : 64 * 1024 ** 2,
    disks,
    tempC: sample.tempC,
    net: [
      {
        name: id === "rpi" ? "eth0" : "tailscale0",
        rxBytes: 8_000_000_000,
        txBytes: 3_000_000_000,
        rxMbps: sample.rxMbps,
        txMbps: sample.txMbps,
      },
    ],
    rxMbps: sample.rxMbps,
    txMbps: sample.txMbps,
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
          utilPct: sample.gpuUtilPct,
          memUsedMiB: Math.round(900 + sample.gpuUtilPct * 18),
          memTotalMiB: host.gpu.memTotalMiB,
          tempC: 52 + sample.gpuUtilPct * 0.18,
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
    pingMs: online ? (node.id === "galaxy" ? 46 + (Math.floor(now / 15000) % 7) : 5 + (Math.floor(now / 12000) % 5) + node.id.length) : null,
    hostname: node.tailscaleName ?? node.id,
  };
}

export function demoSnapshot(config: AppConfig, now = Date.now()): FleetSnapshot {
  const nodes: NodeSnapshot[] = config.nodes.map((node) => {
    const host = HOSTS[node.id] ?? fallbackHost(node);
    const online = true;
    const metrics = node.kind === "linux" ? linuxMetrics(node.id, host, now) : null;
    return {
      id: node.id,
      name: node.name,
      shortName: node.shortName,
      kind: node.kind,
      color: node.color,
      subtitle: node.subtitle,
      icon: node.icon,
      photo: node.photo,
      status: online ? "online" : "offline",
      lastSeen: new Date(now).toISOString(),
      error: null,
      tailscale: peerFor(node, host, now, online),
      metrics: metrics && node.gpu === false ? { ...metrics, gpu: null } : metrics,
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
  resetWorkloadCache();
  const out: Record<string, HistoryPoint[]> = {};
  const step = 30_000;
  const start = now - 24 * 60 * 60 * 1000;
  for (const node of config.nodes) out[node.id] = [];
  for (let t = start; t <= now; t += step) {
    const snap = demoSnapshot(config, t);
    for (const node of snap.nodes) {
      if (node.kind !== "linux") continue;
      const m = node.metrics;
      out[node.id]!.push({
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
  }
  return out;
}
