import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { validateMachine } from "../server/machines.ts";
import { snapshotLeaksPrivateData } from "../server/privacy.ts";
import { isSafeIdentityFile } from "../server/safe.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = "admin-panel-token";

async function waitForHealth(url: string): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < 20_000) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("server did not start");
}

function startServer(port: number, env: Record<string, string>): ChildProcess {
  return spawn(resolve(ROOT, "node_modules/.bin/tsx"), ["server/index.ts"], {
    cwd: ROOT,
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DEMO_MODE: "true",
      PUBLIC_REDACT_IPS: "true",
      HISTORY_PATH: "",
      CONFIG_PATH: "./config.example.yaml",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function stop(child: ChildProcess | null): void {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

describe("admin machine validation", () => {
  test("rejects malicious SSH host, user, service, and identity inputs", () => {
    const badHost = validateMachine({
      name: "Evil",
      kind: "linux",
      mode: "ssh",
      host: "omen;reboot",
      user: "palash",
      tailscaleName: "evil",
    });
    assert.equal(badHost.ok, false);

    const badUser = validateMachine({
      name: "Evil",
      kind: "linux",
      mode: "ssh",
      host: "omen",
      user: "palash;id",
      tailscaleName: "evil",
    });
    assert.equal(badUser.ok, false);

    const badService = validateMachine({
      name: "Evil",
      kind: "linux",
      mode: "ssh",
      host: "omen",
      services: ["nginx; reboot"],
      tailscaleName: "evil",
    });
    assert.equal(badService.ok, false);

    const badIdentity = validateMachine({
      name: "Evil",
      kind: "linux",
      mode: "ssh",
      host: "omen",
      identityFile: "../../etc/passwd",
      tailscaleName: "evil",
    });
    assert.equal(badIdentity.ok, false);
    assert.equal(isSafeIdentityFile("-oProxyCommand=id"), false);
    assert.equal(isSafeIdentityFile("/home/palash/.ssh/id_ed25519"), true);
  });
});

describe("admin API fail-closed", () => {
  let child: ChildProcess | null = null;
  const dir = mkdtempSync(join(tmpdir(), "tnm-admin-closed-"));
  const port = 8811;

  test("mutating admin endpoints refuse to run without ADMIN_TOKEN", async () => {
    child = startServer(port, {
      ADMIN_TOKEN: "",
      MACHINES_PATH: join(dir, "machines.json"),
    });
    await waitForHealth(`http://127.0.0.1:${port}/api/health`);

    const status = await fetch(`http://127.0.0.1:${port}/api/admin/status`).then((r) => r.json());
    assert.equal(status.adminEnabled, false);
    assert.equal(status.authenticated, false);
    assert.equal("token" in status, false);

    const create = await fetch(`http://127.0.0.1:${port}/api/admin/machines`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Nope", kind: "linux", host: "nope", tailscaleName: "nope" }),
    });
    assert.equal(create.status, 503);
    const body = await create.json();
    assert.match(String(body.error), /ADMIN_TOKEN must be configured/);

    const listed = await fetch(`http://127.0.0.1:${port}/api/admin/machines`);
    assert.equal(listed.status, 503);
  });

  after(() => {
    stop(child);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("admin API lifecycle", () => {
  let child: ChildProcess | null = null;
  const dir = mkdtempSync(join(tmpdir(), "tnm-admin-"));
  const machinesPath = join(dir, "machines.json");
  const port = 8812;
  const auth = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };

  test("rejects missing or wrong tokens and accepts a valid token", async () => {
    child = startServer(port, {
      ADMIN_TOKEN: TOKEN,
      MACHINES_PATH: machinesPath,
    });
    await waitForHealth(`http://127.0.0.1:${port}/api/health`);

    const missing = await fetch(`http://127.0.0.1:${port}/api/admin/machines`);
    assert.equal(missing.status, 401);

    const wrong = await fetch(`http://127.0.0.1:${port}/api/admin/machines`, {
      headers: { Authorization: "Bearer wrong-token" },
    });
    assert.equal(wrong.status, 401);

    const ok = await fetch(`http://127.0.0.1:${port}/api/admin/machines`, { headers: auth });
    assert.equal(ok.status, 200);
    const json = await ok.json();
    assert.equal(json.nodes.length, 6);

    const headerAuth = await fetch(`http://127.0.0.1:${port}/api/admin/status`, {
      headers: { "x-admin-token": TOKEN },
    }).then((r) => r.json());
    assert.equal(headerAuth.adminEnabled, true);
    assert.equal(headerAuth.authenticated, true);
  });

  test("creates, edits, reorders, deletes, persists, and updates the live snapshot", async () => {
    const created = await fetch(`http://127.0.0.1:${port}/api/admin/machines`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        id: "lab-ssh",
        name: "Lab SSH Box",
        shortName: "Lab",
        kind: "linux",
        color: "#8fd4a4",
        subtitle: "Staging",
        icon: "server",
        mode: "ssh",
        host: "100.64.12.99",
        user: "palash",
        port: 22,
        services: ["sshd"],
        tailscaleName: "lab-ssh",
      }),
    });
    assert.equal(created.status, 200);
    const createdJson = await created.json();
    assert.equal(createdJson.nodes.at(-1).id, "lab-ssh");

    const disk = JSON.parse(readFileSync(machinesPath, "utf8")) as { nodes: Array<{ id: string; user?: string; host?: string }> };
    assert.equal(disk.nodes.some((n) => n.id === "lab-ssh" && n.user === "palash" && n.host === "100.64.12.99"), true);

    const snap = await fetch(`http://127.0.0.1:${port}/api/snapshot`).then((r) => r.json());
    assert.equal(snap.nodes.some((n: { id: string }) => n.id === "lab-ssh"), true);
    assert.deepEqual(snapshotLeaksPrivateData(snap), []);
    const dumped = JSON.stringify(snap);
    assert.equal(dumped.includes("palash@"), false);
    assert.equal(dumped.includes("100.64.12.99"), false);

    const edited = await fetch(`http://127.0.0.1:${port}/api/admin/machines/lab-ssh`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({
        name: "Lab SSH Box",
        shortName: "Lab",
        kind: "linux",
        color: "#74b9ff",
        subtitle: "Staging edited",
        icon: "server",
        mode: "ssh",
        host: "100.64.12.99",
        user: "palash",
        tailscaleName: "lab-ssh",
      }),
    });
    assert.equal(edited.status, 200);

    const ids = (await fetch(`http://127.0.0.1:${port}/api/admin/machines`, { headers: auth }).then((r) => r.json())).nodes.map(
      (n: { id: string }) => n.id,
    ) as string[];
    const reordered = ["lab-ssh", ...ids.filter((id) => id !== "lab-ssh")];
    const reorder = await fetch(`http://127.0.0.1:${port}/api/admin/machines/reorder`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ ids: reordered }),
    });
    assert.equal(reorder.status, 200);
    const afterReorder = await fetch(`http://127.0.0.1:${port}/api/snapshot`).then((r) => r.json());
    assert.equal(afterReorder.nodes[0].id, "lab-ssh");

    const tested = await fetch(`http://127.0.0.1:${port}/api/admin/machines/test`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        name: "Lab SSH Box",
        kind: "linux",
        mode: "ssh",
        host: "100.64.12.99",
        user: "palash",
        tailscaleName: "lab-ssh",
      }),
    }).then((r) => r.json());
    assert.equal(tested.ok, true);

    const discover = await fetch(`http://127.0.0.1:${port}/api/admin/tailscale/discover`, { headers: auth }).then((r) => r.json());
    assert.equal(Array.isArray(discover.peers), true);

    const evil = await fetch(`http://127.0.0.1:${port}/api/admin/machines`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        name: "Bad",
        kind: "linux",
        mode: "ssh",
        host: "../../etc/passwd",
        user: "root",
        tailscaleName: "bad",
      }),
    });
    assert.equal(evil.status, 400);

    stop(child);
    child = startServer(port, {
      ADMIN_TOKEN: TOKEN,
      MACHINES_PATH: machinesPath,
    });
    await waitForHealth(`http://127.0.0.1:${port}/api/health`);
    const reloaded = await fetch(`http://127.0.0.1:${port}/api/admin/machines`, { headers: auth }).then((r) => r.json());
    assert.equal(reloaded.nodes[0].id, "lab-ssh");
    assert.equal(reloaded.nodes.find((n: { id: string }) => n.id === "lab-ssh")?.subtitle, "Staging edited");

    const removed = await fetch(`http://127.0.0.1:${port}/api/admin/machines/lab-ssh`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(removed.status, 200);
    const afterDelete = await fetch(`http://127.0.0.1:${port}/api/snapshot`).then((r) => r.json());
    assert.equal(afterDelete.nodes.some((n: { id: string }) => n.id === "lab-ssh"), false);
    const history = await fetch(`http://127.0.0.1:${port}/api/nodes/lab-ssh/history`);
    assert.equal(history.status, 404);
  });

  after(() => {
    stop(child);
    rmSync(dir, { recursive: true, force: true });
  });
});
