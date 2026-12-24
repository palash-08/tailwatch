import { createHash, timingSafeEqual } from "node:crypto";
import type { FleetSnapshot, NodeSnapshot } from "./types.js";

const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const USERHOST_RE = /\b[A-Za-z0-9._-]+@[A-Za-z0-9._:-]+\b/g;

export function maskIp(ip: string | null): string | null {
  if (!ip) return null;
  if (ip.includes(":")) return "fd7a:…";
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return "redacted";
}

export function redactText(value: string | null | undefined): string | null {
  if (value == null) return null;
  return value.replace(IPV4_RE, (ip) => maskIp(ip) ?? "x.x.x.x").replace(USERHOST_RE, "redacted");
}

function header(headers: Record<string, unknown>, name: string): string {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  return typeof direct === "string" ? direct : "";
}

export function adminTokenConfigured(): boolean {
  return Boolean(process.env.ADMIN_TOKEN && process.env.ADMIN_TOKEN.trim());
}

export function tokensEqual(provided: string, expected: string): boolean {
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function presentedAdminToken(headers: Record<string, unknown>): string {
  const auth = header(headers, "authorization");
  const headerToken = header(headers, "x-admin-token");
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return headerToken.trim();
}

export function isAdminTokenValid(headers: Record<string, unknown>): boolean {
  const expected = process.env.ADMIN_TOKEN?.trim() ?? "";
  if (!expected) return false;
  const provided = presentedAdminToken(headers);
  if (!provided) return false;
  return tokensEqual(provided, expected);
}

export function isAdminRequest(headers: Record<string, unknown>): boolean {
  if (isAdminTokenValid(headers)) return true;

  if (process.env.TRUST_CLOUDFLARE_ACCESS === "true") {
    const cf = header(headers, "cf-access-authenticated-user-email");
    const allowed = process.env.ADMIN_EMAIL;
    if (cf && allowed && cf.toLowerCase() === allowed.toLowerCase()) return true;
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
          comm: safeComm(p.comm),
        })),
      }
    : null;
  return {
    ...node,
    error: node.error ? "unreachable" : null,
    tailscale,
    metrics,
  };
}

export function applyPrivacy(
  snapshot: FleetSnapshot,
  privacy: boolean,
  admin: boolean,
): FleetSnapshot {
  const hide = privacy && !admin;
  return {
    ...snapshot,
    privacy,
    admin,
    nodes: snapshot.nodes.map((n) => redactNode(n, hide)),
  };
}

export function safeComm(value: string | null | undefined): string {
  const base = String(value ?? "")
    .split(/[\\/]/)
    .pop() ?? "";
  const token = base.trim().split(/\s+/)[0] ?? "";
  const cleaned = token.replace(/[^A-Za-z0-9._+-]/g, "").slice(0, 32);
  return cleaned || "unknown";
}

export function snapshotLeaksPrivateData(payload: unknown): string[] {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  const leaks: string[] = [];
  const ipv4 = text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? [];
  for (const ip of ipv4) {
    if (ip.endsWith(".x.x")) continue;
    const parts = ip.split(".").map(Number);
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) leaks.push(ip);
  }
  const ipv6 = text.match(/\bfd7a:[0-9a-f:.]+\b/gi) ?? [];
  for (const ip of ipv6) {
    if (ip === "fd7a:…" || ip.startsWith("fd7a:…")) continue;
    leaks.push(ip);
  }
  if (/"hostname"\s*:\s*"[^"]+"/.test(text)) leaks.push("hostname");
  if (/"command"\s*:/.test(text)) leaks.push("command");
  if (/[A-Za-z0-9._-]+@[0-9A-Za-z.-]+/.test(text)) leaks.push("user@host");
  return leaks;
}
