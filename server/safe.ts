const HOST_RE =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9._-]{0,251}[A-Za-z0-9])?|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9A-Fa-f:]+\])$/;
const USER_RE = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/;
const SERVICE_RE = /^[A-Za-z0-9][A-Za-z0-9@_.+-]{0,63}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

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
  return true;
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
