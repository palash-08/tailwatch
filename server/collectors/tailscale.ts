import { spawn } from "node:child_process";
import type { PathKind, TailscalePeer } from "../types.js";

interface TsDevice {
  name?: string;
  hostname?: string;
  addresses?: string[];
  lastSeen?: string;
  os?: string;
  clientVersion?: string;
  online?: boolean;
  connectedToControl?: boolean;
}

interface TsStatusJson {
  Self?: TsPeerStatus;
  Peer?: Record<string, TsPeerStatus>;
}

interface TsPeerStatus {
  HostName?: string;
  DNSName?: string;
  TailscaleIPs?: string[];
  OS?: string;
  Online?: boolean;
  LastSeen?: string;
  Relay?: string;
  CurAddr?: string;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

let oauthCache: CachedToken | null = null;

function run(command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("timeout"));
    }, timeoutMs);
    child.stdout.on("data", (c) => {
      stdout += String(c);
    });
    child.stderr.on("data", (c) => {
      stderr += String(c);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `exit ${code}`));
    });
  });
}

function ipv4Of(addrs: string[] | undefined): string | null {
  return addrs?.find((a) => a.includes(".")) ?? null;
}
function ipv6Of(addrs: string[] | undefined): string | null {
  return addrs?.find((a) => a.includes(":")) ?? null;
}

export function pathOf(curAddr?: string, relay?: string): PathKind {
  if (curAddr) return "direct";
  if (relay) return "derp";
  return "unknown";
}

export function normalizeName(value: string | undefined): string {
  return (value ?? "").toLowerCase().replace(/\.$/, "").split(".")[0] ?? "";
}

export function namesMatch(configured: string, candidate: string | undefined): boolean {
  const a = normalizeName(configured);
  const b = normalizeName(candidate);
  return Boolean(a) && a === b;
}

export function matcherHits(configured: string, keys: string[], ipv4?: string | null, ipv6?: string | null): boolean {
  if (!configured) return false;
  if (ipv4 && configured === ipv4) return true;
  if (ipv6 && configured.toLowerCase() === ipv6.toLowerCase()) return true;
  return keys.some((k) => namesMatch(configured, k));
}

async function fetchOAuthToken(): Promise<string> {
  const now = Date.now();
  if (oauthCache && oauthCache.expiresAt - 30_000 > now) return oauthCache.token;
  const body = new URLSearchParams({
    client_id: process.env.TAILSCALE_OAUTH_CLIENT_ID ?? "",
    client_secret: process.env.TAILSCALE_OAUTH_CLIENT_SECRET ?? "",
  });
  const res = await fetch("https://api.tailscale.com/api/v2/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) return "";
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  const token = json.access_token ?? "";
  const ttl = Math.max(60, Number(json.expires_in) || 3600);
  if (token) oauthCache = { token, expiresAt: now + ttl * 1000 };
  return token;
}

async function fetchApiDevices(): Promise<TsDevice[] | null> {
  const tailnet = process.env.TAILSCALE_TAILNET || "-";
  let token = process.env.TAILSCALE_API_KEY || "";

  if (!token && process.env.TAILSCALE_OAUTH_CLIENT_ID && process.env.TAILSCALE_OAUTH_CLIENT_SECRET) {
    token = await fetchOAuthToken();
  }

  if (!token) return null;
  const res = await fetch(
    `https://api.tailscale.com/api/v2/tailnet/${encodeURIComponent(tailnet)}/devices?fields=default`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (res.status === 401 && oauthCache) {
    oauthCache = null;
  }
  if (!res.ok) return null;
  try {
    const json = (await res.json()) as { devices?: TsDevice[] };
    return Array.isArray(json.devices) ? json.devices : [];
  } catch {
    return null;
  }
}

async function fetchLocalStatus(): Promise<TsStatusJson | null> {
  try {
    const raw = await run("tailscale", ["status", "--json"], 4000);
    return JSON.parse(raw) as TsStatusJson;
  } catch {
    return null;
  }
}

async function pingPeer(ip: string | null): Promise<number | null> {
  if (!ip) return null;
  try {
    const out = await run("tailscale", ["ping", "-c", "1", "--timeout", "2s", ip], 2500);
    const m = out.match(/in\s+([\d.]+)\s*ms/i) ?? out.match(/([\d.]+)\s*ms/);
    const n = m ? Number(m[1]) : Number.NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function apiOnline(d: TsDevice): boolean {
  if (typeof d.connectedToControl === "boolean") return d.connectedToControl;
  if (typeof d.online === "boolean") return d.online;
  if (!d.lastSeen) return false;
  const t = Date.parse(d.lastSeen);
  return Number.isFinite(t) && Date.now() - t < 5 * 60_000;
}

function localIndex(local: TsStatusJson | null): Map<string, TsPeerStatus> {
  const map = new Map<string, TsPeerStatus>();
  if (!local) return map;
  const all = [local.Self, ...Object.values(local.Peer ?? {})].filter(Boolean) as TsPeerStatus[];
  for (const p of all) {
    for (const key of [normalizeName(p.HostName), normalizeName(p.DNSName)]) {
      if (key) map.set(key, p);
    }
  }
  return map;
}

export async function collectTailscale(names: string[]): Promise<Map<string, TailscalePeer>> {
  const map = new Map<string, TailscalePeer>();
  const api = await fetchApiDevices();
  const local = await fetchLocalStatus();
  const localByName = localIndex(local);

  const peers: Array<{ keys: string[]; peer: TailscalePeer }> = [];

  if (api) {
    for (const d of api) {
      const online = apiOnline(d);
      const localPeer = localByName.get(normalizeName(d.hostname)) ?? localByName.get(normalizeName(d.name));
      peers.push({
        keys: [normalizeName(d.hostname), normalizeName(d.name)].filter(Boolean),
        peer: {
          online,
          lastSeen: online ? new Date().toISOString() : d.lastSeen ?? localPeer?.LastSeen ?? null,
          ipv4: ipv4Of(d.addresses) ?? ipv4Of(localPeer?.TailscaleIPs),
          ipv6: ipv6Of(d.addresses) ?? ipv6Of(localPeer?.TailscaleIPs),
          os: d.os ?? localPeer?.OS ?? null,
          clientVersion: d.clientVersion ?? null,
          path: pathOf(localPeer?.CurAddr, localPeer?.Relay),
          relay: localPeer?.Relay ?? null,
          pingMs: null,
          hostname: d.hostname ?? d.name ?? null,
        },
      });
    }
  } else if (local) {
    const all = [local.Self, ...Object.values(local.Peer ?? {})].filter(Boolean) as TsPeerStatus[];
    for (const p of all) {
      const online = Boolean(p.Online);
      peers.push({
        keys: [normalizeName(p.HostName), normalizeName(p.DNSName)].filter(Boolean),
        peer: {
          online,
          lastSeen: online ? new Date().toISOString() : p.LastSeen ?? null,
          ipv4: ipv4Of(p.TailscaleIPs),
          ipv6: ipv6Of(p.TailscaleIPs),
          os: p.OS ?? null,
          clientVersion: null,
          path: pathOf(p.CurAddr, p.Relay),
          relay: p.Relay ?? null,
          pingMs: null,
          hostname: p.HostName ?? null,
        },
      });
    }
  }

  const matched = names.map((name) => {
    const hit = peers.find((p) => matcherHits(name, p.keys, p.peer.ipv4, p.peer.ipv6));
    return { name, peer: hit ? { ...hit.peer } : null };
  });

  await Promise.all(
    matched.map(async ({ peer }) => {
      if (peer?.online && peer.ipv4) peer.pingMs = await pingPeer(peer.ipv4);
    }),
  );

  for (const { name, peer } of matched) {
    if (peer) map.set(name, peer);
  }
  return map;
}

export interface DiscoveredPeer {
  hostname: string;
  dnsName: string | null;
  os: string | null;
  ipv4: string | null;
  ipv6: string | null;
  online: boolean;
}

export async function listTailscalePeers(): Promise<DiscoveredPeer[]> {
  const api = await fetchApiDevices();
  const local = await fetchLocalStatus();
  const out: DiscoveredPeer[] = [];
  const seen = new Set<string>();

  const push = (peer: DiscoveredPeer) => {
    const key = normalizeName(peer.hostname) || peer.ipv4 || peer.dnsName || "";
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(peer);
  };

  if (api) {
    for (const d of api) {
      push({
        hostname: d.hostname || d.name || "",
        dnsName: d.name ?? null,
        os: d.os ?? null,
        ipv4: ipv4Of(d.addresses),
        ipv6: ipv6Of(d.addresses),
        online: apiOnline(d),
      });
    }
  } else if (local) {
    const all = [local.Self, ...Object.values(local.Peer ?? {})].filter(Boolean) as TsPeerStatus[];
    for (const p of all) {
      push({
        hostname: p.HostName || normalizeName(p.DNSName),
        dnsName: p.DNSName ?? null,
        os: p.OS ?? null,
        ipv4: ipv4Of(p.TailscaleIPs),
        ipv6: ipv6Of(p.TailscaleIPs),
        online: Boolean(p.Online),
      });
    }
  }
  return out.filter((p) => p.hostname);
}

export function resetOAuthCache(): void {
  oauthCache = null;
}
