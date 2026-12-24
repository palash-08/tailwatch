import type { FleetSnapshot, NodeSnapshot } from "./types.js";

function maskIp(ip: string | null): string | null {
  if (!ip) return null;
  if (ip.includes(":")) return "fd7a:…";
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return "redacted";
}

export function isAdminRequest(
  headers: Record<string, unknown>,
  queryToken?: string,
): boolean {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) return false;
  const auth = String(headers.authorization ?? "");
  const headerToken = String(headers["x-admin-token"] ?? "");
  const cf = String(headers["cf-access-authenticated-user-email"] ?? "");
  if (auth === `Bearer ${expected}` || headerToken === expected) return true;
  if (queryToken && queryToken === expected) return true;
  if (cf && process.env.ADMIN_EMAIL && cf.toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  return false;
}

export function redactNode(node: NodeSnapshot, privacy: boolean): NodeSnapshot {
  if (!privacy) return node;
  const tailscale = node.tailscale
    ? {
        ...node.tailscale,
        ipv4: maskIp(node.tailscale.ipv4),
        ipv6: maskIp(node.tailscale.ipv6),
        hostname: null,
      }
    : null;
  const metrics = node.metrics
    ? {
        ...node.metrics,
        hostname: undefined,
        processes: node.metrics.processes.map((p) => ({
          pid: p.pid,
          cpuPct: p.cpuPct,
          memPct: p.memPct,
          comm: p.comm,
        })),
      }
    : null;
  return { ...node, tailscale, metrics };
}

export function applyPrivacy(
  snapshot: FleetSnapshot,
  privacy: boolean,
  admin: boolean,
): FleetSnapshot {
  return {
    ...snapshot,
    privacy,
    admin,
    nodes: snapshot.nodes.map((n) => redactNode(n, privacy && !admin)),
  };
}
