export type NodeKind = "linux" | "android";
export type NodeStatus = "online" | "offline" | "degraded";
export type CollectMode = "ssh" | "local";
export type PathKind = "direct" | "derp" | "unknown";

export interface DiskMount {
  mount: string;
  fs: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
}

export interface NetIface {
  name: string;
  rxBytes: number;
  txBytes: number;
  rxMbps: number;
  txMbps: number;
}

export interface ServiceState {
  name: string;
  state: string;
}

export interface DockerContainer {
  name: string;
  cpuPct: number;
  memBytes: number;
  memLimitBytes: number;
}

export interface ProcessInfo {
  pid: number;
  cpuPct: number;
  memPct: number;
  comm: string;
  command?: string;
}

export interface GpuStats {
  name: string;
  utilPct: number;
  memUsedMiB: number;
  memTotalMiB: number;
  tempC: number;
}

export interface LinuxMetrics {
  cpuPct: number;
  cores: number;
  load1: number;
  load5: number;
  load15: number;
  memTotalBytes: number;
  memUsedBytes: number;
  memAvailBytes: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  disks: DiskMount[];
  tempC: number | null;
  net: NetIface[];
  rxMbps: number;
  txMbps: number;
  uptimeSec: number;
  os: string;
  kernel: string;
  hostname?: string;
  services: ServiceState[];
  containers: DockerContainer[];
  processes: ProcessInfo[];
  gpu: GpuStats | null;
}

export interface TailscalePeer {
  online: boolean;
  lastSeen: string | null;
  ipv4: string | null;
  ipv6: string | null;
  os: string | null;
  clientVersion: string | null;
  path: PathKind;
  relay: string | null;
  pingMs: number | null;
  hostname?: string | null;
}

export interface NodeSnapshot {
  id: string;
  name: string;
  shortName: string;
  kind: NodeKind;
  color: string;
  subtitle: string;
  status: NodeStatus;
  lastSeen: string | null;
  error: string | null;
  tailscale: TailscalePeer | null;
  metrics: LinuxMetrics | null;
}

export interface HistoryPoint {
  t: number;
  cpuPct: number | null;
  memPct: number | null;
  tempC: number | null;
  rxMbps: number | null;
  txMbps: number | null;
  load1: number | null;
  gpuUtilPct: number | null;
}

export interface FleetSnapshot {
  generatedAt: string;
  demo: boolean;
  privacy: boolean;
  admin: boolean;
  pollIntervalMs: number;
  locationLabel: string;
  timezone: string;
  onlineCount: number;
  nodeCount: number;
  nodes: NodeSnapshot[];
}

export interface NodeConfig {
  id: string;
  name: string;
  shortName: string;
  kind: NodeKind;
  color: string;
  subtitle: string;
  mode?: CollectMode;
  host?: string;
  user?: string;
  port?: number;
  identityFile?: string;
  gpu?: boolean;
  services?: string[];
  tailscaleName?: string;
}

export interface AppConfig {
  demo: boolean;
  pollIntervalMs: number;
  publicRedactIps: boolean;
  locationLabel: string;
  timezone: string;
  ssh: {
    user: string;
    port: number;
    identityFile?: string;
    controlPersist: number;
    connectTimeout: number;
  };
  nodes: NodeConfig[];
}
