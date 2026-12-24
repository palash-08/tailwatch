import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { isSafeHost, isSafeId, isSafeIdentityFile, isSafeUser, safePort, safeServices } from "./safe.js";
import type { AppConfig, NodeConfig } from "./types.js";

const DEFAULT_NODES: NodeConfig[] = [
  {
    id: "omen",
    name: "HP Omen PC",
    shortName: "PC",
    kind: "linux",
    color: "#d6adf2",
    subtitle: "Omarchy · Ryzen 7 7840HS · RTX 4050",
    mode: "ssh",
    host: "omen",
    gpu: true,
    services: ["docker", "sshd"],
    tailscaleName: "omen",
  },
  {
    id: "oracle",
    name: "Oracle Cloud VM",
    shortName: "Oracle",
    kind: "linux",
    color: "#61c985",
    subtitle: "Prod · T3 Code · OpenBot · palash.pro",
    mode: "local",
    host: "oracle",
    services: ["nginx", "docker", "t3-code", "openbot"],
    tailscaleName: "oracle",
  },
  {
    id: "aws",
    name: "AWS VM",
    shortName: "AWS",
    kind: "linux",
    color: "#e3b866",
    subtitle: "Compute · T3 Code",
    mode: "ssh",
    host: "aws",
    services: ["docker", "t3-code"],
    tailscaleName: "aws",
  },
  {
    id: "rpi",
    name: "Raspberry Pi 4",
    shortName: "RPi 4",
    kind: "linux",
    color: "#8fd4a4",
    subtitle: "RPi 4B 2GB · Mini Projects",
    mode: "ssh",
    host: "rpi",
    services: ["docker", "ssh"],
    tailscaleName: "rpi",
  },
  {
    id: "oneplus",
    name: "OnePlus 12",
    shortName: "OnePlus",
    kind: "android",
    color: "#74b9ff",
    subtitle: "Tailscale Status Only",
    tailscaleName: "oneplus-12",
  },
  {
    id: "galaxy",
    name: "Galaxy S22",
    shortName: "Galaxy",
    kind: "android",
    color: "#ee9a7d",
    subtitle: "Tailscale Status Only",
    tailscaleName: "galaxy-s22",
  },
];

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function loadYaml(): Record<string, unknown> | null {
  const candidates = [
    process.env.CONFIG_PATH,
    "./config.yaml",
    "./config.example.yaml",
  ].filter((p): p is string => Boolean(p));

  const demoEnv = process.env.DEMO_MODE;
  const allowExample = demoEnv == null || demoEnv === "" || ["1", "true", "yes", "on"].includes(demoEnv.toLowerCase());

  for (const candidate of candidates) {
    if (candidate === "./config.example.yaml" && !allowExample && process.env.CONFIG_PATH !== "./config.example.yaml") {
      continue;
    }
    const path = resolve(candidate);
    if (!existsSync(path)) continue;
    const parsed = parseYaml(readFileSync(path, "utf8"));
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
  }
  return null;
}

function asNodes(raw: unknown): NodeConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_NODES;
  return raw.map((item, index) => {
    const n = item as Partial<NodeConfig>;
    const fallback = DEFAULT_NODES[index] ?? DEFAULT_NODES[0];
    const id = String(n.id ?? fallback.id);
    const host = n.host ? String(n.host) : undefined;
    const user = n.user ? String(n.user) : undefined;
    return {
      id: isSafeId(id) ? id : fallback.id,
      name: String(n.name ?? fallback.name),
      shortName: String(n.shortName ?? n.name ?? fallback.shortName),
      kind: n.kind === "android" ? "android" : "linux",
      color: String(n.color ?? fallback.color),
      subtitle: String(n.subtitle ?? fallback.subtitle),
      mode: n.mode === "local" ? "local" : n.kind === "android" ? undefined : "ssh",
      host: host && isSafeHost(host) ? host : undefined,
      user: user && isSafeUser(user) ? user : undefined,
      port: n.port != null ? safePort(n.port) : undefined,
      identityFile: n.identityFile && isSafeIdentityFile(String(n.identityFile)) ? String(n.identityFile) : undefined,
      gpu: Boolean(n.gpu),
      services: Array.isArray(n.services) ? safeServices(n.services.map(String)) : fallback.services,
      tailscaleName: n.tailscaleName ?? fallback.tailscaleName,
    };
  });
}

export function loadConfig(): AppConfig {
  const yaml = loadYaml() ?? {};
  const ssh = (yaml.ssh ?? {}) as Record<string, unknown>;
  const demoEnv = process.env.DEMO_MODE;
  const demo =
    demoEnv != null && demoEnv !== ""
      ? envBool("DEMO_MODE", true)
      : yaml.demo !== false;

  return {
    demo,
    pollIntervalMs: envInt(
      "POLL_INTERVAL_MS",
      typeof yaml.pollIntervalMs === "number" ? yaml.pollIntervalMs : 10000,
    ),
    publicRedactIps: envBool(
      "PUBLIC_REDACT_IPS",
      yaml.publicRedactIps !== false,
    ),
    locationLabel: String(yaml.locationLabel ?? "Trichy"),
    timezone: String(yaml.timezone ?? "Asia/Kolkata"),
    ssh: {
      user: isSafeUser(String(ssh.user ?? "palash")) ? String(ssh.user ?? "palash") : "palash",
      port: safePort(ssh.port, 22),
      identityFile:
        typeof ssh.identityFile === "string" && isSafeIdentityFile(ssh.identityFile) ? ssh.identityFile : undefined,
      controlPersist: typeof ssh.controlPersist === "number" ? ssh.controlPersist : 120,
      connectTimeout: typeof ssh.connectTimeout === "number" ? ssh.connectTimeout : 5,
    },
    nodes: asNodes(yaml.nodes),
  };
}

export function nodeById(config: AppConfig, id: string): NodeConfig | undefined {
  return config.nodes.find((n) => n.id === id);
}
