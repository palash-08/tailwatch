import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { defaultIconFor, defaultPhotoFor, readMachinesFile } from "./machines.js";
import { isSafeHost, isSafeId, isSafeIdentityFile, isSafeTailscaleMatcher, isSafeUser, safePort, safeServices } from "./safe.js";
import type { AppConfig, NodeConfig } from "./types.js";

export const DEFAULT_NODES: NodeConfig[] = [
  {
    id: "omen",
    name: "HP Omen PC",
    shortName: "PC",
    kind: "linux",
    color: "#d6adf2",
    subtitle: "Omarchy · Ryzen 7 7840HS · RTX 4050",
    icon: "laptop",
    mode: "ssh",
    host: "omen",
    gpu: true,
    docker: true,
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
    icon: "server",
    mode: "local",
    host: "oracle",
    docker: true,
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
    icon: "cloud",
    mode: "ssh",
    host: "aws",
    docker: true,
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
    icon: "pi",
    mode: "ssh",
    host: "rpi",
    docker: true,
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
    icon: "oneplus-12-white",
    photo: "oneplus-12-white",
    tailscaleName: "oneplus-12",
  },
  {
    id: "galaxy",
    name: "Galaxy S22",
    shortName: "Galaxy",
    kind: "android",
    color: "#ee9a7d",
    subtitle: "Tailscale Status Only",
    icon: "galaxy-s22-white",
    photo: "galaxy-s22-white",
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
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_NODES.map((n) => ({ ...n }));
  return raw.map((item, index) => {
    const n = item as Partial<NodeConfig> & { kind?: string };
    const fallback = DEFAULT_NODES[index] ?? DEFAULT_NODES[0]!;
    const id = String(n.id ?? fallback.id);
    const host = n.host ? String(n.host) : undefined;
    const user = n.user ? String(n.user) : undefined;
    const kindRaw = String(n.kind ?? "");
    const kind = kindRaw === "android" || kindRaw === "phone" ? "android" : "linux";
    const tailscaleName = n.tailscaleName ? String(n.tailscaleName) : fallback.tailscaleName;
    const node: NodeConfig = {
      id: isSafeId(id) ? id : fallback.id,
      name: String(n.name ?? fallback.name),
      shortName: String(n.shortName ?? n.name ?? fallback.shortName),
      kind,
      color: String(n.color ?? fallback.color),
      subtitle: String(n.subtitle ?? fallback.subtitle),
      mode: n.mode === "local" ? "local" : kind === "android" ? undefined : "ssh",
      host: host && isSafeHost(host) ? host : undefined,
      user: user && isSafeUser(user) ? user : undefined,
      port: n.port != null ? safePort(n.port) : undefined,
      identityFile: n.identityFile && isSafeIdentityFile(String(n.identityFile)) ? String(n.identityFile) : undefined,
      gpu: Boolean(n.gpu),
      docker: n.docker == null ? kind === "linux" : Boolean(n.docker),
      services: Array.isArray(n.services) ? safeServices(n.services.map(String)) : fallback.services,
      tailscaleName: tailscaleName && isSafeTailscaleMatcher(tailscaleName) ? tailscaleName : fallback.tailscaleName,
    };
    node.icon = defaultIconFor({ ...node, icon: n.icon, photo: n.photo });
    node.photo = defaultPhotoFor({ ...node, icon: n.icon, photo: n.photo });
    return node;
  });
}

export function loadSeedNodes(): NodeConfig[] {
  const yaml = loadYaml() ?? {};
  return asNodes(yaml.nodes);
}

export function loadInventoryNodes(): NodeConfig[] {
  return readMachinesFile() ?? loadSeedNodes();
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
    nodes: loadInventoryNodes(),
  };
}

export function nodeById(config: AppConfig, id: string): NodeConfig | undefined {
  return config.nodes.find((n) => n.id === id);
}
