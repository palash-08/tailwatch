export type NodeKind = "linux" | "android";
export type NodeStatus = "online" | "offline" | "degraded";
export type PathKind = "direct" | "derp" | "unknown";
export type LinuxIcon = "laptop" | "server" | "cloud" | "pi" | "generic";
export type PhonePhoto = "oneplus-12-white" | "galaxy-s22-white" | "generic-phone";
export type MachineKind = "linux" | "phone";
export type CollectMode = "ssh" | "local";

export interface DiskMount {
  mount: string;
  fs: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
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
  net: { name: string; rxBytes: number; txBytes: number; rxMbps: number; txMbps: number }[];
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
  icon?: LinuxIcon | PhonePhoto;
  photo?: PhonePhoto;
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

export type RangeKey = "15m" | "1h" | "6h" | "24h";

export const COLOR_PRESETS = [
  { id: "lilac", color: "#d6adf2", label: "Lilac" },
  { id: "mint", color: "#61c985", label: "Mint" },
  { id: "amber", color: "#e3b866", label: "Amber" },
  { id: "sage", color: "#8fd4a4", label: "Sage" },
  { id: "sky", color: "#74b9ff", label: "Sky" },
  { id: "coral", color: "#ee9a7d", label: "Coral" },
] as const;

export interface AdminMachine {
  id: string;
  name: string;
  shortName: string;
  kind: MachineKind | NodeKind;
  color: string;
  subtitle: string;
  icon?: LinuxIcon | PhonePhoto;
  photo?: PhonePhoto;
  mode?: CollectMode;
  host?: string;
  user?: string;
  port?: number;
  identityFile?: string;
  gpu?: boolean;
  docker?: boolean;
  services?: string[];
  tailscaleName?: string;
}

export interface AdminStatus {
  adminEnabled: boolean;
  authenticated: boolean;
}

export interface TestResult {
  ok: boolean;
  latencyMs: number;
  os?: string | null;
  uptimeSec?: number | null;
  hostname?: string | null;
  error?: string;
  errors?: string[];
  demo?: boolean;
}

export interface DiscoverPeer {
  hostname: string;
  os: string | null;
  ipv4: string | null;
  online: boolean;
  suggestedKind: MachineKind;
}
