import type {
  AppConfig,
  FleetSnapshot,
  NodeConfig,
  NodeSnapshot,
  NodeStatus,
  TailscalePeer,
} from "../types.js";
import { demoSnapshot } from "./demo.js";
import { runLocalProbe, runSshProbe } from "./exec.js";
import { parseProbe, type PrevNet } from "./parse.js";
import { collectTailscale } from "./tailscale.js";

const prevNet = new Map<string, PrevNet>();
const lastGood = new Map<string, NodeSnapshot>();

function decorate(node: NodeConfig, snap: NodeSnapshot): NodeSnapshot {
  return {
    ...snap,
    icon: node.icon,
    photo: node.photo,
  };
}

function statusOf(online: boolean, degraded: boolean): NodeStatus {
  if (!online) return "offline";
  if (degraded) return "degraded";
  return "online";
}

function degradedMetrics(node: NodeSnapshot): boolean {
  const m = node.metrics;
  if (!m) return false;
  if (m.cpuPct >= 92) return true;
  if (m.memTotalBytes > 0 && m.memUsedBytes / m.memTotalBytes >= 0.94) return true;
  if (m.tempC != null && m.tempC >= 90) return true;
  const root = m.disks.find((d) => d.mount === "/") ?? m.disks[0];
  if (root && root.totalBytes > 0 && root.usedBytes / root.totalBytes >= 0.92) return true;
  if (m.services.some((s) => s.state !== "active" && s.state !== "unknown")) return true;
  return false;
}

async function collectLinux(
  config: AppConfig,
  node: NodeConfig,
): Promise<{ metrics: NodeSnapshot["metrics"]; error: string | null }> {
  try {
    const raw =
      node.mode === "local"
        ? await runLocalProbe(node.services ?? [])
        : await runSshProbe(config, node);
    const parsed = parseProbe(raw, prevNet.get(node.id) ?? null);
    prevNet.set(node.id, parsed.nextNet);
    const metrics = parsed.metrics
      ? {
          ...parsed.metrics,
          containers: node.docker === false ? [] : parsed.metrics.containers,
          gpu: node.gpu ? parsed.metrics.gpu : null,
        }
      : null;
    return { metrics, error: null };
  } catch (err) {
    return {
      metrics: lastGood.get(node.id)?.metrics ?? null,
      error: err instanceof Error ? err.message : "unreachable",
    };
  }
}

export function emptyPeer(): TailscalePeer {
  return {
    online: false,
    lastSeen: null,
    ipv4: null,
    ipv6: null,
    os: null,
    clientVersion: null,
    path: "unknown",
    relay: null,
    pingMs: null,
  };
}

export async function collectFleet(config: AppConfig): Promise<FleetSnapshot> {
  if (config.demo) return demoSnapshot(config);

  const names = config.nodes.map((n) => n.tailscaleName ?? n.id);
  const linuxNodes = config.nodes.filter((n) => n.kind === "linux");
  const [ts, linuxCollected] = await Promise.all([
    collectTailscale(names).catch(() => new Map()),
    Promise.all(linuxNodes.map(async (node) => [node.id, await collectLinux(config, node)] as const)),
  ]);
  const linuxById = new Map(linuxCollected);
  const now = new Date().toISOString();

  const nodes = config.nodes.map((node) => {
      const peer = ts.get(node.tailscaleName ?? node.id) ?? emptyPeer();
      if (node.kind === "android") {
        const online = Boolean(peer.online);
        const snap: NodeSnapshot = {
          id: node.id,
          name: node.name,
          shortName: node.shortName,
          kind: node.kind,
          color: node.color,
          subtitle: node.subtitle,
          status: online ? "online" : "offline",
          lastSeen: online ? now : peer.lastSeen ?? lastGood.get(node.id)?.lastSeen ?? null,
          error: ts.has(node.tailscaleName ?? node.id) ? null : "tailscale peer not found",
          tailscale: peer,
          metrics: null,
        };
        if (online) lastGood.set(node.id, snap);
        return decorate(node, snap);
      }

      const { metrics, error } = linuxById.get(node.id) ?? { metrics: lastGood.get(node.id)?.metrics ?? null, error: "unreachable" };
      const sshOnline = Boolean(metrics) && !error;
      const tsOnline = peer.online;
      const online = sshOnline || tsOnline;
      const snap: NodeSnapshot = {
        id: node.id,
        name: node.name,
        shortName: node.shortName,
        kind: node.kind,
        color: node.color,
        subtitle: node.subtitle,
        status: "offline",
        lastSeen: online ? now : lastGood.get(node.id)?.lastSeen ?? peer.lastSeen ?? null,
        error: sshOnline ? null : error,
        tailscale: peer,
        metrics: sshOnline ? metrics : lastGood.get(node.id)?.metrics ?? metrics,
      };
      snap.status = statusOf(online, sshOnline ? degradedMetrics(snap) : Boolean(error && tsOnline));
      if (sshOnline) lastGood.set(node.id, snap);
      return decorate(node, snap);
  });

  return {
    generatedAt: now,
    demo: false,
    privacy: config.publicRedactIps,
    admin: false,
    pollIntervalMs: config.pollIntervalMs,
    locationLabel: config.locationLabel,
    timezone: config.timezone,
    onlineCount: nodes.filter((n) => n.status !== "offline").length,
    nodeCount: nodes.length,
    nodes,
  };
}

export function resetFleetState(): void {
  prevNet.clear();
  lastGood.clear();
}

export function pruneFleetState(keepIds: Iterable<string>): void {
  const keep = new Set(keepIds);
  for (const id of [...prevNet.keys()]) {
    if (!keep.has(id)) prevNet.delete(id);
  }
  for (const id of [...lastGood.keys()]) {
    if (!keep.has(id)) lastGood.delete(id);
  }
}
