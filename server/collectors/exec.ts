import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";
import { assertSafeSshTarget, isSafeIdentityFile, safePort, safeServices } from "../safe.js";
import type { AppConfig, NodeConfig } from "../types.js";

const PROBE = readFileSync(new URL("./probe.sh", import.meta.url), "utf8");
export const SOCKET_DIR = resolve("data/ssh");

function expandHome(path: string): string {
  if (path.startsWith("~/")) return resolve(homedir(), path.slice(2));
  return path;
}

export function ensureSocketDir(): string {
  mkdirSync(SOCKET_DIR, { recursive: true, mode: 0o700 });
  chmodSync(SOCKET_DIR, 0o700);
  return SOCKET_DIR;
}

export function controlPathFor(user: string, host: string, port: number): string {
  assertSafeSshTarget(user, host, port);
  const id = createHash("sha256").update(`${user}@${host}:${port}`).digest("hex").slice(0, 24);
  const path = resolve(SOCKET_DIR, id);
  if (!path.startsWith(SOCKET_DIR + sep) && path !== SOCKET_DIR) {
    throw new Error("invalid control path");
  }
  return path;
}

function run(
  command: string,
  args: string[],
  input: string | null,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      if (stdout.length > 1_000_000) child.kill("SIGKILL");
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 64_000) stderr = stderr.slice(-64_000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ stdout, stderr, code: code ?? 1 });
    });
    if (input != null) child.stdin.end(input);
    else child.stdin.end();
  });
}

export async function runLocalProbe(services: string[]): Promise<string> {
  const result = await run("sh", ["-s", "--", ...safeServices(services)], PROBE, 12_000);
  if (result.code !== 0 && !result.stdout.includes("==CPU0==")) {
    throw new Error(result.stderr.trim() || `local probe exited ${result.code}`);
  }
  return result.stdout;
}

export async function runSshProbe(config: AppConfig, node: NodeConfig): Promise<string> {
  ensureSocketDir();
  const user = node.user ?? config.ssh.user;
  const host = node.host;
  if (!host) throw new Error("missing ssh host");
  const port = safePort(node.port ?? config.ssh.port, 22);
  assertSafeSshTarget(user, host, port);
  const identity = node.identityFile ?? config.ssh.identityFile;
  const controlPath = controlPathFor(user, host, port);
  const knownHosts = resolve(SOCKET_DIR, "known_hosts");

  const args = [
    "-o",
    "BatchMode=yes",
    "-o",
    `ConnectTimeout=${Math.max(1, Math.min(30, config.ssh.connectTimeout))}`,
    "-o",
    "ControlMaster=auto",
    "-o",
    `ControlPath=${controlPath}`,
    "-o",
    `ControlPersist=${Math.max(10, Math.min(600, config.ssh.controlPersist))}s`,
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    `UserKnownHostsFile=${knownHosts}`,
    "-o",
    "IdentitiesOnly=yes",
    "-p",
    String(port),
  ];
  if (identity) {
    if (!isSafeIdentityFile(identity)) throw new Error("invalid ssh identity file");
    args.push("-i", expandHome(identity));
  }
  args.push(`${user}@${host}`, "sh", "-s", "--", ...safeServices(node.services));

  const result = await run("ssh", args, PROBE, (config.ssh.connectTimeout + 12) * 1000);
  if (result.code !== 0 && !result.stdout.includes("==CPU0==")) {
    const err = result.stderr.trim() || `ssh exited ${result.code}`;
    throw new Error(err.split("\n").slice(-3).join(" "));
  }
  return result.stdout;
}
