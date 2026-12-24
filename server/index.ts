import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { registerAdminRoutes } from "./admin.js";
import { loadConfig, nodeById } from "./config.js";
import { collectFleet, pruneFleetState } from "./collectors/fleet.js";
import { seedDemoHistory } from "./collectors/demo.js";
import { applyPrivacy, isAdminRequest } from "./privacy.js";
import { HistoryStore } from "./store.js";
import type { FleetSnapshot, NodeConfig } from "./types.js";

loadDotEnv();

const config = loadConfig();
const historyPath = process.env.HISTORY_PATH === "" ? null : resolve(process.env.HISTORY_PATH || "./data/history.json");
const store = new HistoryStore(config.demo ? null : historyPath);

if (config.demo) {
  store.clear();
  const seeded = seedDemoHistory(config);
  for (const [id, series] of Object.entries(seeded)) store.seed(id, series);
}

let latest: FleetSnapshot | null = null;
let collecting: Promise<FleetSnapshot> | null = null;
const sseClients = new Set<{ write: (chunk: string) => void; admin: boolean }>();
const refreshHits = new Map<string, number[]>();

async function refresh(): Promise<FleetSnapshot> {
  if (collecting) return collecting;
  collecting = (async () => {
    try {
      const snap = await collectFleet(config);
      latest = snap;
      store.record(snap);
      broadcast(snap);
      return snap;
    } catch {
      if (latest) return latest;
      throw new Error("collector unavailable");
    }
  })();
  try {
    return await collecting;
  } finally {
    collecting = null;
  }
}

async function applyNodes(nodes: NodeConfig[]): Promise<FleetSnapshot> {
  if (collecting) {
    try {
      await collecting;
    } catch {
      /* continue with the new inventory */
    }
  }
  config.nodes = nodes;
  const ids = nodes.map((n) => n.id);
  store.retain(ids);
  pruneFleetState(ids);
  if (config.demo) {
    for (const node of nodes) {
      if (node.kind === "linux" && store.size(node.id) === 0) {
        const seeded = seedDemoHistory({ ...config, nodes: [node] });
        store.seed(node.id, seeded[node.id] ?? []);
      }
    }
  }
  latest = null;
  return refresh();
}

function broadcast(snap: FleetSnapshot): void {
  const cache = new Map<boolean, string>();
  for (const client of sseClients) {
    try {
      let payload = cache.get(client.admin);
      if (!payload) {
        payload = `data: ${JSON.stringify(applyPrivacy(snap, config.publicRedactIps, client.admin))}\n\n`;
        cache.set(client.admin, payload);
      }
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function pruneRateLimit(now: number, windowMs: number): void {
  for (const [ip, hits] of refreshHits) {
    const next = hits.filter((t) => now - t < windowMs);
    if (next.length === 0) refreshHits.delete(ip);
    else refreshHits.set(ip, next);
  }
  if (refreshHits.size > 4096) {
    const extra = [...refreshHits.keys()].slice(0, refreshHits.size - 4096);
    for (const ip of extra) refreshHits.delete(ip);
  }
}

function rateLimit(ip: string, limit = 8, windowMs = 60_000): boolean {
  const now = Date.now();
  pruneRateLimit(now, windowMs);
  const hits = (refreshHits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    refreshHits.set(ip, hits);
    return false;
  }
  hits.push(now);
  refreshHits.set(ip, hits);
  return true;
}

function adminOf(req: { headers: Record<string, unknown> }): boolean {
  return isAdminRequest(req.headers);
}

function present(req: { headers: Record<string, unknown> }, snap: FleetSnapshot): FleetSnapshot {
  return applyPrivacy(snap, config.publicRedactIps, adminOf(req));
}

const app = Fastify({ logger: false, trustProxy: true });

app.setErrorHandler((err, _req, reply) => {
  const statusCode =
    err && typeof err === "object" && "statusCode" in err && typeof err.statusCode === "number" ? err.statusCode : 500;
  const status = statusCode >= 400 ? statusCode : 500;
  reply.code(status).send({ error: status >= 500 ? "internal error" : "request failed" });
});

app.addHook("onSend", async (_req, reply, payload) => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("X-Frame-Options", "DENY");
  reply.header("Referrer-Policy", "no-referrer");
  reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  reply.header("X-DNS-Prefetch-Control", "off");
  reply.header("Cross-Origin-Resource-Policy", "same-origin");
  return payload;
});

app.get("/api/health", async () => ({
  ok: true,
  demo: config.demo,
  authRequired: Boolean(process.env.ADMIN_TOKEN),
  generatedAt: latest?.generatedAt ?? null,
}));

registerAdminRoutes(app, {
  getConfig: () => config,
  applyNodes,
});

app.get("/api/snapshot", async (req) => {
  const snap = latest ?? (await refresh());
  return present(req, snap);
});

app.get("/api/nodes/:id/history", async (req, reply) => {
  const { id } = req.params as { id: string };
  if (!nodeById(config, id)) {
    return reply.code(404).send({ error: "unknown node" });
  }
  const query = req.query as { range?: string };
  const range = query.range ?? "1h";
  const windowMs =
    range === "15m" ? 15 * 60_000 : range === "6h" ? 6 * 60 * 60_000 : range === "24h" ? 24 * 60 * 60_000 : 60 * 60_000;
  return {
    id,
    range,
    points: store.range(id, Date.now() - windowMs),
  };
});

app.post("/api/refresh", async (req, reply) => {
  const admin = adminOf(req);
  if (process.env.ADMIN_TOKEN && !admin) {
    return reply.code(401).send({ error: "admin token required" });
  }
  const ip = req.ip || "unknown";
  if (!rateLimit(ip)) {
    return reply.code(429).send({ error: "refresh rate limited" });
  }
  const snap = await refresh();
  return present(req, snap);
});

app.get("/api/stream", async (req, reply) => {
  reply.hijack();
  reply.raw.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const client = {
    admin: adminOf(req),
    write: (chunk: string) => {
      reply.raw.write(chunk);
    },
  };
  sseClients.add(client);
  const snap = latest ?? (await refresh());
  client.write(`data: ${JSON.stringify(present(req, snap))}\n\n`);
  const heartbeat = setInterval(() => {
    try {
      reply.raw.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(client);
    }
  }, 15000);
  req.raw.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(client);
  });
});

const dist = resolve("dist");
if (existsSync(dist)) {
  await app.register(fastifyStatic, {
    root: dist,
    wildcard: false,
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/")) {
      return reply.code(404).send({ error: "not found" });
    }
    return reply.sendFile("index.html");
  });
}

const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 8787);

await refresh();
setInterval(() => {
  refresh().catch(() => undefined);
}, Math.max(5000, config.pollIntervalMs));

await app.listen({ host, port });
console.log(`tailnet-monitor listening on http://${host}:${port} demo=${config.demo}`);

function loadDotEnv(): void {
  const path = resolve(".env");
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null) process.env[key] = value;
  }
}
