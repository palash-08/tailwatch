import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { loadConfig, nodeById } from "./config.js";
import { collectFleet } from "./collectors/fleet.js";
import { seedDemoHistory } from "./collectors/demo.js";
import { applyPrivacy, isAdminRequest } from "./privacy.js";
import { HistoryStore } from "./store.js";
import type { FleetSnapshot } from "./types.js";

loadDotEnv();

const config = loadConfig();
const historyPath = process.env.HISTORY_PATH === "" ? null : resolve(process.env.HISTORY_PATH || "./data/history.json");
const store = new HistoryStore(historyPath);

if (config.demo) {
  const seeded = seedDemoHistory(config);
  for (const [id, series] of Object.entries(seeded)) store.seed(id, series);
}

let latest: FleetSnapshot | null = null;
let collecting: Promise<FleetSnapshot> | null = null;
const sseClients = new Set<{ write: (chunk: string) => void }>();
const refreshHits = new Map<string, number[]>();

async function refresh(): Promise<FleetSnapshot> {
  if (collecting) return collecting;
  collecting = (async () => {
    const snap = await collectFleet(config);
    latest = snap;
    store.record(snap);
    broadcast(snap);
    return snap;
  })();
  try {
    return await collecting;
  } finally {
    collecting = null;
  }
}

function broadcast(snap: FleetSnapshot): void {
  const payload = `data: ${JSON.stringify(applyPrivacy(snap, config.publicRedactIps, false))}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function rateLimit(ip: string, limit = 8, windowMs = 60_000): boolean {
  const now = Date.now();
  const hits = (refreshHits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    refreshHits.set(ip, hits);
    return false;
  }
  hits.push(now);
  refreshHits.set(ip, hits);
  return true;
}

function adminOf(req: { headers: Record<string, unknown>; query: unknown }): boolean {
  const query = (req.query ?? {}) as { token?: string };
  return isAdminRequest(req.headers, query.token);
}

function present(req: { headers: Record<string, unknown>; query: unknown }, snap: FleetSnapshot): FleetSnapshot {
  const admin = adminOf(req);
  return applyPrivacy(snap, config.publicRedactIps, admin);
}

const app = Fastify({ logger: false, trustProxy: true });

app.addHook("onSend", async (_req, reply, payload) => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("X-Frame-Options", "DENY");
  reply.header("Referrer-Policy", "no-referrer");
  reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  reply.header("X-DNS-Prefetch-Control", "off");
  return payload;
});

app.get("/api/health", async () => ({
  ok: true,
  demo: config.demo,
  generatedAt: latest?.generatedAt ?? null,
}));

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
  if (config.publicRedactIps && process.env.ADMIN_TOKEN && !admin) {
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
