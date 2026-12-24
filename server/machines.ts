import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  isColorPreset,
  isLinuxIcon,
  isPhonePhoto,
  isSafeHost,
  isSafeId,
  isSafeIdentityFile,
  isSafeService,
  isSafeTailscaleMatcher,
  isSafeUser,
  safePort,
  sanitizeText,
  slugId,
} from "./safe.js";

import type { CollectMode, LinuxIcon, MachinesFile, NodeConfig, NodeKind, PhonePhoto } from "./types.js";

export const MAX_MACHINES = 24;
export const ADMIN_SETUP_ERROR = "ADMIN_TOKEN must be configured in .env to use the web admin panel";

export interface MachineInput {
  id?: unknown;
  name?: unknown;
  shortName?: unknown;
  kind?: unknown;
  color?: unknown;
  subtitle?: unknown;
  icon?: unknown;
  photo?: unknown;
  mode?: unknown;
  host?: unknown;
  user?: unknown;
  port?: unknown;
  identityFile?: unknown;
  gpu?: unknown;
  docker?: unknown;
  services?: unknown;
  tailscaleName?: unknown;
}

export interface ValidationResult {
  ok: boolean;
  node?: NodeConfig;
  errors: string[];
}

export function machinesPath(): string {
  return resolve(process.env.MACHINES_PATH || "./data/machines.json");
}

export function defaultIconFor(node: Pick<NodeConfig, "id" | "kind" | "icon" | "photo">): LinuxIcon | PhonePhoto {
  if (node.kind === "android") {
    if (node.photo && isPhonePhoto(node.photo)) return node.photo;
    if (node.icon && isPhonePhoto(node.icon)) return node.icon;
    if (node.id === "oneplus") return "oneplus-12-white";
    if (node.id === "galaxy") return "galaxy-s22-white";
    return "generic-phone";
  }
  if (node.icon && isLinuxIcon(node.icon)) return node.icon;
  if (node.id === "omen") return "laptop";
  if (node.id === "oracle") return "server";
  if (node.id === "aws") return "cloud";
  if (node.id === "rpi") return "pi";
  return "generic";
}

export function defaultPhotoFor(node: Pick<NodeConfig, "id" | "kind" | "photo" | "icon">): PhonePhoto | undefined {
  if (node.kind !== "android") return undefined;
  const photo = String(defaultIconFor(node));
  return isPhonePhoto(photo) ? photo : "generic-phone";
}

function asKind(value: unknown): NodeKind | null {
  if (value === "linux") return "linux";
  if (value === "android" || value === "phone") return "android";
  return null;
}

function asMode(value: unknown, kind: NodeKind): CollectMode | undefined {
  if (kind === "android") return undefined;
  return value === "local" ? "local" : "ssh";
}

function asServices(value: unknown, errors: string[]): string[] {
  if (value == null || value === "") return [];
  const raw = Array.isArray(value)
    ? value.map(String)
    : String(value)
        .split(/[,\s]+/)
        .filter(Boolean);
  if (raw.length > 16) errors.push("at most 16 systemd services");
  const services: string[] = [];
  for (const item of raw.slice(0, 16)) {
    if (!isSafeService(item)) {
      errors.push(`invalid systemd service: ${item}`);
      continue;
    }
    if (!services.includes(item)) services.push(item);
  }
  return services;
}

export function validateMachine(input: MachineInput, existingIds: string[] = [], currentId?: string): ValidationResult {
  const errors: string[] = [];
  const kind = asKind(input.kind);
  if (!kind) errors.push("kind must be linux or phone");

  const name = sanitizeText(input.name, 64);
  if (!name) errors.push("name is required");

  const requestedId = sanitizeText(input.id, 64);
  const id = requestedId || slugId(name);
  if (!id || !isSafeId(id)) errors.push("id must be a short alphanumeric slug");
  if (id && existingIds.includes(id) && id !== currentId) errors.push("id already exists");

  const shortName = sanitizeText(input.shortName, 16, name.slice(0, 16) || "Node");
  const subtitle = sanitizeText(input.subtitle, 120, kind === "android" ? "Tailscale Status Only" : "Linux host");
  const colorRaw = sanitizeText(input.color, 16, "#d6adf2").toLowerCase();
  if (input.color != null && String(input.color).trim() && !isColorPreset(colorRaw)) {
    errors.push("color must be one of the six pastel presets");
  }

  const tailscaleName = sanitizeText(input.tailscaleName, 253);
  if (tailscaleName && !isSafeTailscaleMatcher(tailscaleName)) {
    errors.push("Tailscale matcher must be a hostname or IP");
  }

  const node: NodeConfig = {
    id,
    name,
    shortName,
    kind: kind ?? "linux",
    color: isColorPreset(colorRaw) ? colorRaw : "#d6adf2",
    subtitle,
    tailscaleName: tailscaleName || undefined,
  };

  if (kind === "android") {
    const photoRaw = sanitizeText(input.photo ?? input.icon, 32, defaultPhotoFor({ id, kind, photo: undefined, icon: undefined }) ?? "generic-phone");
    if (!isPhonePhoto(photoRaw)) errors.push("phone photo must be oneplus-12-white, galaxy-s22-white, or generic-phone");
    node.photo = isPhonePhoto(photoRaw) ? photoRaw : "generic-phone";
    node.icon = node.photo;
    if (!tailscaleName) errors.push("phones need a Tailscale hostname or IP matcher");
  } else {
    const mode = asMode(input.mode, "linux") ?? "ssh";
    node.mode = mode;
    const iconRaw = sanitizeText(input.icon, 32, defaultIconFor({ id, kind: "linux", icon: undefined, photo: undefined }));
    if (!isLinuxIcon(iconRaw)) errors.push("icon must be laptop, server, cloud, pi, or generic");
    node.icon = isLinuxIcon(iconRaw) ? iconRaw : "generic";
    node.gpu = Boolean(input.gpu);
    node.docker = input.docker == null ? true : Boolean(input.docker);
    node.services = asServices(input.services, errors);

    if (mode === "ssh") {
      const host = sanitizeText(input.host, 253);
      if (!host) errors.push("SSH host is required");
      else if (!isSafeHost(host)) errors.push("SSH host contains invalid characters");
      else node.host = host;

      const user = sanitizeText(input.user, 32);
      if (user) {
        if (!isSafeUser(user)) errors.push("SSH user contains invalid characters");
        else node.user = user;
      }

      if (input.port != null && input.port !== "") {
        const port = Number(input.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push("SSH port must be 1-65535");
        else node.port = safePort(port, 22);
      }

      const identityFile = sanitizeText(input.identityFile, 240);
      if (identityFile) {
        if (!isSafeIdentityFile(identityFile)) errors.push("identity file path is invalid");
        else node.identityFile = identityFile;
      }
    } else {
      const host = sanitizeText(input.host, 253);
      if (host) {
        if (!isSafeHost(host)) errors.push("host contains invalid characters");
        else node.host = host;
      }
    }
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, node, errors: [] };
}

export function normalizeStoredNode(raw: unknown, index: number, fallback: NodeConfig[]): NodeConfig | null {
  const input = (raw ?? {}) as MachineInput;
  const seed = fallback[index] ?? fallback[0];
  const result = validateMachine(
    {
      ...seed,
      ...input,
      kind: input.kind ?? seed?.kind,
      id: input.id ?? seed?.id,
      name: input.name ?? seed?.name,
    },
    [],
  );
  return result.node ?? null;
}

export function readMachinesFile(path = machinesPath()): NodeConfig[] | null {
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as MachinesFile | NodeConfig[];
    const nodes = Array.isArray(parsed) ? parsed : parsed?.nodes;
    if (!Array.isArray(nodes) || nodes.length === 0) return null;
    const out: NodeConfig[] = [];
    const ids: string[] = [];
    for (const item of nodes) {
      const incoming = { ...(item as MachineInput) };
      if (typeof incoming.color === "string" && !isColorPreset(incoming.color.toLowerCase())) {
        incoming.color = "#d6adf2";
      }
      const result = validateMachine(incoming, ids);
      if (!result.ok || !result.node) return null;
      out.push(result.node);
      ids.push(result.node.id);
    }
    return out;
  } catch {
    return null;
  }
}

export function writeMachinesFile(nodes: NodeConfig[], path = machinesPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const payload: MachinesFile = { version: 1, nodes: persistableNodes(nodes) };
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, path);
}

export function persistableNodes(nodes: NodeConfig[]): NodeConfig[] {
  return nodes.map((node) => ({
    ...node,
    color: isColorPreset(node.color.toLowerCase()) ? node.color.toLowerCase() : "#d6adf2",
    icon: defaultIconFor(node),
    photo: defaultPhotoFor(node),
  }));
}
