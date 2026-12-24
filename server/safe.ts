const HOST_RE =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9._-]{0,251}[A-Za-z0-9])?|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9A-Fa-f:]+\])$/;
const USER_RE = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/;
const SERVICE_RE = /^[A-Za-z0-9][A-Za-z0-9@_.+-]{0,63}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const IDENTITY_RE = /^(?:~\/)?[A-Za-z0-9._/-]+$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9A-Fa-f:]+$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;

export const COLOR_PRESETS = ["#d6adf2", "#61c985", "#e3b866", "#8fd4a4", "#74b9ff", "#ee9a7d"] as const;
export const LINUX_ICONS = ["laptop", "server", "cloud", "pi", "generic"] as const;
export const PHONE_PHOTOS = ["oneplus-12-white", "galaxy-s22-white", "generic-phone"] as const;

export function finite(n: unknown, fallback = 0): number {
  const v = typeof n === "number" ? n : Number(n);
  return Number.isFinite(v) ? v : fallback;
}

export function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function isSafeHost(value: string): boolean {
  return HOST_RE.test(value) && !value.includes("..") && !value.includes("/") && !value.includes("\\");
}

export function isSafeUser(value: string): boolean {
  return USER_RE.test(value);
}

export function isSafeService(value: string): boolean {
  return SERVICE_RE.test(value);
}

export function isSafeId(value: string): boolean {
  return ID_RE.test(value);
}

export function isSafeIdentityFile(value: string): boolean {
  if (!value || value.startsWith("-") || value.includes("\0") || value.includes("\n") || value.includes("\r")) {
    return false;
  }
  if (value.includes("..") || value.includes("//") || !IDENTITY_RE.test(value)) return false;
  return true;
}

export function isSafeTailscaleMatcher(value: string): boolean {
  if (!value) return false;
  if (IPV4_RE.test(value)) {
    return value.split(".").every((part) => {
      const n = Number(part);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  if (value.includes(":") && IPV6_RE.test(value)) return true;
  return isSafeHost(value);
}

export function isColorPreset(value: string): value is (typeof COLOR_PRESETS)[number] {
  return (COLOR_PRESETS as readonly string[]).includes(value.toLowerCase());
}

export function isLinuxIcon(value: string): value is (typeof LINUX_ICONS)[number] {
  return (LINUX_ICONS as readonly string[]).includes(value);
}

export function isPhonePhoto(value: string): value is (typeof PHONE_PHOTOS)[number] {
  return (PHONE_PHOTOS as readonly string[]).includes(value);
}

export function sanitizeText(value: unknown, max: number, fallback = ""): string {
  const text = String(value ?? "")
    .replace(CONTROL_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return text || fallback;
}

export function slugId(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return isSafeId(slug) ? slug : "";
}

export function safePort(value: unknown, fallback = 22): number {
  const n = Math.trunc(finite(value, fallback));
  return n >= 1 && n <= 65535 ? n : fallback;
}

export function assertSafeSshTarget(user: string, host: string, port: number): void {
  if (!isSafeUser(user)) throw new Error("invalid ssh user");
  if (!isSafeHost(host)) throw new Error("invalid ssh host");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("invalid ssh port");
}

export function safeServices(values: string[] | undefined): string[] {
  return (values ?? []).filter(isSafeService);
}
