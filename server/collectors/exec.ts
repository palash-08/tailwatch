import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { AppConfig, NodeConfig } from "../types.js";

const PROBE = readFileSync(new URL("./probe.sh", import.meta.url), "utf8");
const SOCKET_DIR = resolve("data/ssh");

function expandHome(path: string): string {
  if (path.startsWith("~/")) return resolve(homedir(), path.slice(2));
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
  const result = await run("sh", ["-s", "--", ...services], PROBE, 12_000);
  if (result.code !== 0 && !result.stdout.includes("==CPU0==")) {
    throw new Error(result.stderr.trim() || `local probe exited ${result.code}`);
  }
  return result.stdout;
}

export async function runSshProbe(
  config: AppConfig,
  node: NodeConfig,
): Promise<string> {
  mkdirSync(SOCKET_DIR, { recursive: true });
  const user = node.user ?? config.ssh.user;
  const host = node.host;
  if (!host) throw new Error("missing ssh host");
  const port = String(node.port ?? config.ssh.port);
  const identity = node.identityFile ?? config.ssh.identityFile;
  const controlPath = resolve(SOCKET_DIR, `${user}@${host}:${port}`);

  const args = [
    "-o",
    "BatchMode=yes",
    "-o",
    `ConnectTimeout=${config.ssh.connectTimeout}`,
    "-o",
    "ControlMaster=auto",
    "-o",
    `ControlPath=${controlPath}`,
    "-o",
    `ControlPersist=${config.ssh.controlPersist}s`,
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-p",
    port,
  ];
  if (identity) {
    args.push("-i", expandHome(identity));
  }
  args.push(`${user}@${host}`, "sh", "-s", "--", ...(node.services ?? []));

  const result = await run("ssh", args, PROBE, (config.ssh.connectTimeout + 12) * 1000);
  if (result.code !== 0 && !result.stdout.includes("==CPU0==")) {
    const err = result.stderr.trim() || `ssh exited ${result.code}`;
    throw new Error(err.split("\n").slice(-3).join(" "));
  }
  return result.stdout;
}
