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
  PeerAPIURL?: string[];
}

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

function pathOf(curAddr?: string, relay?: string): PathKind {
  if (curAddr) return "direct";
  if (relay) return "derp";
  return "unknown";
}

function normalizeName(value: string | undefined): string {
  return (value ?? "").toLowerCase().replace(/\.$/, "").split(".")[0] ?? "";
}

async function fetchApiDevices(): Promise<TsDevice[] | null> {
  const tailnet = process.env.TAILSCALE_TAILNET || "-";
  let token = process.env.TAILSCALE_API_KEY || "";

  if (!token && process.env.TAILSCALE_OAUTH_CLIENT_ID && process.env.TAILSCALE_OAUTH_CLIENT_SECRET) {
    const body = new URLSearchParams({
      client_id: process.env.TAILSCALE_OAUTH_CLIENT_ID,
      client_secret: process.env.TAILSCALE_OAUTH_CLIENT_SECRET,
    });
    const res = await fetch("https://api.tailscale.com/api/v2/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string };
    token = json.access_token ?? "";
  }

  if (!token) return null;
  const res = await fetch(
    `https://api.tailscale.com/api/v2/tailnet/${encodeURIComponent(tailnet)}/devices`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return null;
  const json = (await res.json()) as { devices?: TsDevice[] };
  return json.devices ?? [];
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
    const out = await run("tailscale", ["ping", "-c", "1", "--timeout", "2s", ip], 3500);
    const m = out.match(/in\s+([\d.]+)\s*ms/i) ?? out.match(/([\d.]+)\s*ms/);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

export async function collectTailscale(
  names: string[],
): Promise<Map<string, TailscalePeer>> {
  const map = new Map<string, TailscalePeer>();
  const api = await fetchApiDevices();
  const local = api ? null : await fetchLocalStatus();

  const peers: Array<{ keys: string[]; peer: TailscalePeer }> = [];

  if (api) {
    for (const d of api) {
      const keys = [normalizeName(d.hostname), normalizeName(d.name)];
      peers.push({
        keys,
        peer: {
          online: Boolean(d.online ?? d.connectedToControl),
          lastSeen: d.lastSeen ?? null,
          ipv4: ipv4Of(d.addresses),
          ipv6: ipv6Of(d.addresses),
          os: d.os ?? null,
          clientVersion: d.clientVersion ?? null,
          path: "unknown",
          relay: null,
          pingMs: null,
          hostname: d.hostname ?? d.name ?? null,
        },
      });
    }
  } else if (local) {
    const all = [local.Self, ...Object.values(local.Peer ?? {})].filter(Boolean) as TsPeerStatus[];
    for (const p of all) {
      const keys = [normalizeName(p.HostName), normalizeName(p.DNSName)];
      peers.push({
        keys,
        peer: {
          online: Boolean(p.Online),
          lastSeen: p.LastSeen ?? null,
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

  for (const name of names) {
    const key = normalizeName(name);
    const hit = peers.find((p) => p.keys.includes(key) || p.keys.some((k) => k.includes(key) || key.includes(k)));
    if (!hit) continue;
    const peer = { ...hit.peer };
    if (peer.online && peer.ipv4) {
      peer.pingMs = await pingPeer(peer.ipv4);
    }
    map.set(name, peer);
  }
  return map;
}
