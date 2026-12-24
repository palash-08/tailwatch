import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { snapshotLeaksPrivateData } from "../server/privacy.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PORT = 8799;

async function waitForHealth(url: string): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < 15_000) {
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

describe("live API privacy", () => {
  let child: ChildProcess | null = null;

  test("public endpoints never leak unredacted tailnet data", async () => {
    child = spawn(resolve(ROOT, "node_modules/.bin/tsx"), ["server/index.ts"], {
      cwd: ROOT,
      detached: true,
      env: {
        ...process.env,
        PORT: String(PORT),
        HOST: "127.0.0.1",
        DEMO_MODE: "true",
        PUBLIC_REDACT_IPS: "true",
        HISTORY_PATH: "",
        ADMIN_TOKEN: "test-admin-token",
        MACHINES_PATH: "/tmp/tailwatch-missing-machines.json",
        CONFIG_PATH: "./config.example.yaml",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    await waitForHealth(`http://127.0.0.1:${PORT}/api/health`);

    const snapshot = await fetch(`http://127.0.0.1:${PORT}/api/snapshot`).then((r) => r.json());
    assert.deepEqual(snapshotLeaksPrivateData(snapshot), []);
    assert.equal(snapshot.admin, false);

    const history = await fetch(`http://127.0.0.1:${PORT}/api/nodes/omen/history?range=15m`).then((r) => r.json());
    assert.deepEqual(snapshotLeaksPrivateData(history), []);

    const refresh = await fetch(`http://127.0.0.1:${PORT}/api/refresh`, { method: "POST" });
    assert.equal(refresh.status, 401);
    assert.deepEqual(snapshotLeaksPrivateData(await refresh.json()), []);

    const missing = await fetch(`http://127.0.0.1:${PORT}/api/nodes/not-a-node/history`);
    assert.equal(missing.status, 404);
    assert.deepEqual(snapshotLeaksPrivateData(await missing.json()), []);

    const unknown = await fetch(`http://127.0.0.1:${PORT}/api/does-not-exist`);
    assert.equal(unknown.status, 404);
    assert.deepEqual(snapshotLeaksPrivateData(await unknown.json()), []);

    const admin = await fetch(`http://127.0.0.1:${PORT}/api/snapshot`, {
      headers: { Authorization: "Bearer test-admin-token" },
    }).then((r) => r.json());
    assert.equal(admin.admin, true);
    assert.match(admin.nodes[0].tailscale.ipv4, /^100\.64\.\d+\.\d+$/);

    const stream = await fetch(`http://127.0.0.1:${PORT}/api/stream`);
    const reader = stream.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    const json = JSON.parse(text.replace(/^data:\s*/, "").trim());
    assert.deepEqual(snapshotLeaksPrivateData(json), []);
    await reader.cancel();

    const adminStream = await fetch(`http://127.0.0.1:${PORT}/api/stream`, {
      headers: { Authorization: "Bearer test-admin-token" },
    });
    const adminReader = adminStream.body!.getReader();
    const adminChunk = await adminReader.read();
    const adminJson = JSON.parse(new TextDecoder().decode(adminChunk.value).replace(/^data:\s*/, "").trim());
    assert.equal(adminJson.admin, true);
    await adminReader.cancel();
  });

  after(() => {
    if (!child?.pid) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  });
});
