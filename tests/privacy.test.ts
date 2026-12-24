import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { applyPrivacy, isAdminRequest, maskIp, snapshotLeaksPrivateData } from "../server/privacy.ts";
import type { FleetSnapshot } from "../server/types.ts";

function sample(): FleetSnapshot {
  return {
    generatedAt: new Date().toISOString(),
    demo: false,
    privacy: true,
    admin: false,
    pollIntervalMs: 10000,
    locationLabel: "Trichy",
    timezone: "Asia/Kolkata",
    onlineCount: 1,
    nodeCount: 1,
    nodes: [
      {
        id: "oracle",
        name: "Oracle Cloud VM",
        shortName: "Oracle",
        kind: "linux",
        color: "#61c985",
        subtitle: "Prod",
        status: "offline",
        lastSeen: new Date().toISOString(),
        error: "palash@100.64.12.8: Permission denied (publickey).",
        tailscale: {
          online: false,
          lastSeen: new Date().toISOString(),
          ipv4: "100.64.12.8",
          ipv6: "fd7a:115c:a1e0::8",
          os: "linux",
          clientVersion: "1.84.0",
          path: "direct",
          relay: null,
          pingMs: 8,
          hostname: "oracle",
        },
        metrics: {
          cpuPct: 12,
          cores: 4,
          load1: 0.2,
          load5: 0.2,
          load15: 0.2,
          memTotalBytes: 1,
          memUsedBytes: 1,
          memAvailBytes: 0,
          swapTotalBytes: 0,
          swapUsedBytes: 0,
          disks: [],
          tempC: 40,
          net: [],
          rxMbps: 0,
          txMbps: 0,
          uptimeSec: 10,
          os: "Ubuntu",
          kernel: "Linux",
          hostname: "oracle-prod",
          services: [],
          containers: [],
          processes: [{ pid: 1, cpuPct: 0, memPct: 0, comm: "systemd", command: "/sbin/init" }],
          gpu: null,
        },
      },
    ],
  };
}

describe("privacy", () => {
  test("masks CGNAT addresses to the public form", () => {
    assert.equal(maskIp("100.64.12.8"), "100.64.x.x");
    assert.equal(maskIp("100.127.1.9"), "100.127.x.x");
    assert.equal(maskIp("fd7a:115c:a1e0::8"), "fd7a:…");
  });

  test("public snapshot leaks no private IPs, hostnames, command lines, or SSH errors", () => {
    const redacted = applyPrivacy(sample(), true, false);
    const leaks = snapshotLeaksPrivateData(redacted);
    assert.deepEqual(leaks, []);
    assert.equal(redacted.nodes[0]?.tailscale?.ipv4, "100.64.x.x");
    assert.equal(redacted.nodes[0]?.tailscale?.hostname, null);
    assert.equal(redacted.nodes[0]?.metrics?.hostname, undefined);
    assert.equal(redacted.nodes[0]?.metrics?.processes[0]?.command, undefined);
    assert.equal(redacted.nodes[0]?.error, "unreachable");
    assert.equal(redacted.nodes[0]?.tailscale?.ipv6, "fd7a:…");
  });

  test("leak detector flags unredacted Tailscale IPv6", () => {
    assert.deepEqual(snapshotLeaksPrivateData({ ipv6: "fd7a:115c:a1e0::8" }), ["fd7a:115c:a1e0::8"]);
    assert.deepEqual(snapshotLeaksPrivateData({ ipv6: "fd7a:…" }), []);
  });

  test("admin snapshot keeps unredacted addresses", () => {
    const open = applyPrivacy(sample(), true, true);
    assert.equal(open.nodes[0]?.tailscale?.ipv4, "100.64.12.8");
    assert.equal(open.admin, true);
  });

  test("query tokens and spoofed Cloudflare headers are not admin", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    process.env.ADMIN_EMAIL = "owner@example.com";
    delete process.env.TRUST_CLOUDFLARE_ACCESS;
    assert.equal(isAdminRequest({ authorization: "Bearer secret-token" }), true);
    assert.equal(isAdminRequest({ "cf-access-authenticated-user-email": "owner@example.com" }), false);
    assert.equal(isAdminRequest({}), false);
    delete process.env.ADMIN_TOKEN;
  });
});
