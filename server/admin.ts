import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { DEFAULT_NODES, loadSeedNodes } from "./config.js";
import { demoSnapshot } from "./collectors/demo.js";
import { runLocalProbe, runSshProbe } from "./collectors/exec.js";
import { parseProbe } from "./collectors/parse.js";
import { collectTailscale, listTailscalePeers, matcherHits, normalizeName, type DiscoveredPeer } from "./collectors/tailscale.js";
import {
  ADMIN_SETUP_ERROR,
  MAX_MACHINES,
  machinesPath,
  validateMachine,
  writeMachinesFile,
  type MachineInput,
} from "./machines.js";
import { adminTokenConfigured, isAdminTokenValid } from "./privacy.js";
import type { AppConfig, FleetSnapshot, NodeConfig } from "./types.js";

export interface AdminRuntime {
  getConfig: () => AppConfig;
  applyNodes: (nodes: NodeConfig[]) => Promise<FleetSnapshot>;
}

const hits = new Map<string, number[]>();

function rateLimit(ip: string, limit = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const next = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (next.length >= limit) {
    hits.set(ip, next);
    return false;
  }
  next.push(now);
  hits.set(ip, next);
  return true;
}

function deny(reply: FastifyReply, code: number, error: string) {
  return reply.code(code).send({ error });
}

function requireAdmin(req: FastifyRequest, reply: FastifyReply): boolean {
  if (!adminTokenConfigured()) {
    deny(reply, 503, ADMIN_SETUP_ERROR);
    return false;
  }
  if (!isAdminTokenValid(req.headers as Record<string, unknown>)) {
    deny(reply, 401, "admin token required");
    return false;
  }
  if (!rateLimit(req.ip || "unknown")) {
    deny(reply, 429, "admin rate limited");
    return false;
  }
  return true;
}

function publicMachine(node: NodeConfig) {
  return {
    ...node,
    kind: node.kind === "android" ? "phone" : "linux",
  };
}

function demoPeers(): DiscoveredPeer[] {
  return [
    { hostname: "omen", dnsName: "omen.tailnet.ts.net", os: "linux", ipv4: "100.64.12.21", ipv6: "fd7a:115c:a1e0::21", online: true },
    { hostname: "oracle", dnsName: "oracle.tailnet.ts.net", os: "linux", ipv4: "100.64.12.8", ipv6: "fd7a:115c:a1e0::8", online: true },
    { hostname: "aws", dnsName: "aws.tailnet.ts.net", os: "linux", ipv4: "100.64.12.14", ipv6: "fd7a:115c:a1e0::14", online: true },
    { hostname: "rpi", dnsName: "rpi.tailnet.ts.net", os: "linux", ipv4: "100.64.12.33", ipv6: "fd7a:115c:a1e0::33", online: true },
    { hostname: "oneplus-12", dnsName: "oneplus-12.tailnet.ts.net", os: "android", ipv4: "100.64.12.41", ipv6: "fd7a:115c:a1e0::41", online: true },
    { hostname: "galaxy-s22", dnsName: "galaxy-s22.tailnet.ts.net", os: "android", ipv4: "100.64.12.42", ipv6: "fd7a:115c:a1e0::42", online: true },
    { hostname: "pixel-8", dnsName: "pixel-8.tailnet.ts.net", os: "android", ipv4: "100.64.12.50", ipv6: "fd7a:115c:a1e0::50", online: true },
  ];
}

function configuredMatchers(nodes: NodeConfig[]): string[] {
  return nodes.flatMap((n) => [n.tailscaleName, n.host, n.id].filter((v): v is string => Boolean(v)));
}

function peerConfigured(peer: DiscoveredPeer, nodes: NodeConfig[]): boolean {
  const keys = [normalizeName(peer.hostname), normalizeName(peer.dnsName ?? undefined)].filter(Boolean);
  return configuredMatchers(nodes).some((matcher) => matcherHits(matcher, keys, peer.ipv4, peer.ipv6));
}

async function testMachine(config: AppConfig, input: MachineInput) {
  const result = validateMachine(input, [], typeof input.id === "string" ? input.id : undefined);
  if (!result.ok || !result.node) {
    return { ok: false, latencyMs: 0, error: result.errors[0] ?? "invalid machine", errors: result.errors };
  }
  const node = result.node;
  const started = Date.now();

  if (config.demo) {
    const snap = demoSnapshot({ ...config, nodes: [node] });
    const live = snap.nodes[0];
    return {
      ok: true,
      latencyMs: Math.max(4, Date.now() - started + 8),
      os: live?.metrics?.os ?? live?.tailscale?.os ?? (node.kind === "android" ? "Android" : "Linux"),
      uptimeSec: live?.metrics?.uptimeSec ?? null,
      hostname: node.tailscaleName ?? node.id,
      demo: true,
    };
  }

  try {
    if (node.kind === "android") {
      const peers = await collectTailscale([node.tailscaleName ?? node.id]);
      const peer = peers.get(node.tailscaleName ?? node.id);
      const latencyMs = Date.now() - started;
      if (!peer) return { ok: false, latencyMs, error: "Tailscale peer not found" };
      if (!peer.online) return { ok: false, latencyMs, error: "Tailscale peer is offline", os: peer.os };
      return { ok: true, latencyMs: peer.pingMs ?? latencyMs, os: peer.os, hostname: peer.hostname ?? node.tailscaleName };
    }

    const raw = node.mode === "local" ? await runLocalProbe(node.services ?? []) : await runSshProbe(config, node);
    const parsed = parseProbe(raw, null);
    return {
      ok: true,
      latencyMs: Date.now() - started,
      os: parsed.metrics.os,
      uptimeSec: parsed.metrics.uptimeSec,
      hostname: parsed.metrics.hostname ?? node.host ?? node.id,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "connection failed",
    };
  }
}

export function registerAdminRoutes(app: FastifyInstance, runtime: AdminRuntime): void {
  app.get("/api/admin/status", async (req) => ({
    adminEnabled: adminTokenConfigured(),
    authenticated: isAdminTokenValid(req.headers as Record<string, unknown>),
  }));

  app.get("/api/admin/machines", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const config = runtime.getConfig();
    return {
      path: machinesPath(),
      nodes: config.nodes.map(publicMachine),
    };
  });

  app.get("/api/admin/machines/export", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const config = runtime.getConfig();
    reply.header("Content-Disposition", 'attachment; filename="machines.json"');
    return { version: 1, nodes: config.nodes };
  });

  app.post("/api/admin/machines", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const config = runtime.getConfig();
    if (config.nodes.length >= MAX_MACHINES) return deny(reply, 400, `at most ${MAX_MACHINES} machines`);
    const result = validateMachine((req.body ?? {}) as MachineInput, config.nodes.map((n) => n.id));
    if (!result.ok || !result.node) return reply.code(400).send({ error: result.errors[0], errors: result.errors });
    const nodes = [...config.nodes, result.node];
    writeMachinesFile(nodes);
    const snap = await runtime.applyNodes(nodes);
    return { node: publicMachine(result.node), nodes: nodes.map(publicMachine), snapshotAt: snap.generatedAt };
  });

  app.post("/api/admin/machines/reorder", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const config = runtime.getConfig();
    const ids = Array.isArray((req.body as { ids?: unknown })?.ids) ? ((req.body as { ids: unknown[] }).ids.map(String)) : [];
    if (ids.length !== config.nodes.length || new Set(ids).size !== ids.length) {
      return deny(reply, 400, "reorder ids must list every machine once");
    }
    const byId = new Map(config.nodes.map((n) => [n.id, n]));
    const nodes: NodeConfig[] = [];
    for (const id of ids) {
      const node = byId.get(id);
      if (!node) return deny(reply, 400, "unknown machine id in reorder");
      nodes.push(node);
    }
    writeMachinesFile(nodes);
    await runtime.applyNodes(nodes);
    return { nodes: nodes.map(publicMachine) };
  });

  app.post("/api/admin/machines/test", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return testMachine(runtime.getConfig(), (req.body ?? {}) as MachineInput);
  });

  app.post("/api/admin/machines/reset", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const nodes = (loadSeedNodes().length ? loadSeedNodes() : DEFAULT_NODES).map((n) => ({ ...n }));
    writeMachinesFile(nodes);
    await runtime.applyNodes(nodes);
    return { nodes: nodes.map(publicMachine) };
  });

  app.get("/api/admin/tailscale/discover", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const config = runtime.getConfig();
    const peers = config.demo ? demoPeers() : await listTailscalePeers().catch(() => []);
    return {
      demo: config.demo,
      peers: peers
        .filter((peer) => !peerConfigured(peer, config.nodes))
        .map((peer) => ({
          hostname: peer.hostname,
          os: peer.os,
          ipv4: peer.ipv4,
          online: peer.online,
          suggestedKind: /android|ios|iphone/i.test(peer.os ?? "") ? "phone" : "linux",
        })),
    };
  });

  app.get("/api/admin/machines/:id", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const node = runtime.getConfig().nodes.find((n) => n.id === id);
    if (!node) return deny(reply, 404, "unknown node");
    return { node: publicMachine(node) };
  });

  app.put("/api/admin/machines/:id", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return updateMachine(req, reply, runtime);
  });

  app.patch("/api/admin/machines/:id", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return updateMachine(req, reply, runtime);
  });

  app.delete("/api/admin/machines/:id", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const config = runtime.getConfig();
    if (!config.nodes.some((n) => n.id === id)) return deny(reply, 404, "unknown node");
    if (config.nodes.length <= 1) return deny(reply, 400, "keep at least one machine");
    const nodes = config.nodes.filter((n) => n.id !== id);
    writeMachinesFile(nodes);
    await runtime.applyNodes(nodes);
    return { nodes: nodes.map(publicMachine) };
  });
}

async function updateMachine(req: FastifyRequest, reply: FastifyReply, runtime: AdminRuntime) {
  const { id } = req.params as { id: string };
  const config = runtime.getConfig();
  const current = config.nodes.find((n) => n.id === id);
  if (!current) return deny(reply, 404, "unknown node");
  const body = { ...current, ...((req.body ?? {}) as MachineInput), id: ((req.body as MachineInput)?.id ?? id) };
  const result = validateMachine(body, config.nodes.map((n) => n.id), id);
  if (!result.ok || !result.node) return reply.code(400).send({ error: result.errors[0], errors: result.errors });
  const nodes = config.nodes.map((n) => (n.id === id ? result.node! : n));
  writeMachinesFile(nodes);
  await runtime.applyNodes(nodes);
  return { node: publicMachine(result.node), nodes: nodes.map(publicMachine) };
}
