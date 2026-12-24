import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { metricsAreFinite, parseProbe } from "../server/collectors/parse.ts";

const GOOD = `
==CPU0==
100 0 50 850 10 0 0 0
==CPU1==
140 0 70 870 12 0 0 0
==NPROC==
4
==LOAD==
0.42 0.31 0.20 1/100 12
==MEM==
2048000 1024000 512000 256000
==DISK==
/dev/nvme0n1p2 1000000000 400000000 600000000 /
shm 1073741824 4096 1073737728 /dev/shm
/dev/sda1 2000000000 100000000 1900000000 /mnt/my disk
==TEMP==
x86_pkg_temp 54000
==NET==
lo 10 10
eth0 1000 2000
==UPTIME==
12345.67
==OS==
Ubuntu 24.04
==KERNEL==
Linux 6.8.0
==HOST==
oracle
==SERVICES==
nginx active
docker inactive
==DOCKER==
openbot|2.4%|180MiB / 24GiB
==PS==
1422 2.2 1.0 node
==GPU==
NVIDIA GeForce RTX 4050 Laptop GPU, 12, 992, 6144, 61
`;

describe("parseProbe", () => {
  test("parses a complete probe without NaN", () => {
    const { metrics } = parseProbe(GOOD, null, 1_000);
    assert.equal(metricsAreFinite(metrics), true);
    assert.ok(metrics.cpuPct > 0 && metrics.cpuPct <= 100);
    assert.equal(metrics.cores, 4);
    assert.equal(metrics.disks.some((d) => d.mount === "/dev/shm"), false);
    assert.equal(metrics.disks.some((d) => d.mount === "/mnt/my disk"), true);
    assert.equal(metrics.tempC, 54);
    assert.equal(metrics.gpu?.name.includes("4050"), true);
    assert.equal(metrics.services[1]?.state, "inactive");
  });

  test("survives empty, partial, and garbage input", () => {
    for (const raw of ["", "not a probe", "==CPU0==\nNaN foo", "==MEM==\n", "==GPU==\nNo devices were found"]) {
      const { metrics } = parseProbe(raw, null);
      assert.equal(metricsAreFinite(metrics), true);
      assert.equal(Number.isFinite(metrics.cpuPct), true);
      assert.equal(metrics.gpu, raw.includes("No devices") ? null : metrics.gpu);
    }
  });

  test("network deltas never become Infinity", () => {
    const first = parseProbe(GOOD, null, 1000);
    const secondRaw = GOOD.replace("eth0 1000 2000", "eth0 5000 9000");
    const second = parseProbe(secondRaw, first.nextNet, 1000);
    assert.equal(Number.isFinite(second.metrics.rxMbps), true);
    assert.equal(Number.isFinite(second.metrics.txMbps), true);
  });

  test("fuzzes random section payloads", () => {
    const alphabet = "abcXYZ012./%| -\n";
    for (let i = 0; i < 200; i += 1) {
      let raw = "";
      for (let j = 0; j < 80; j += 1) raw += alphabet[Math.floor(Math.random() * alphabet.length)];
      const { metrics } = parseProbe(`==CPU0==\n${raw}\n==MEM==\n${raw}\n==DISK==\n${raw}\n==NET==\n${raw}\n==PS==\n${raw}`, null);
      assert.equal(metricsAreFinite(metrics), true);
    }
  });

  test("strips command arguments from process names", () => {
    const { metrics } = parseProbe("==PS==\n99 1.0 0.2 /usr/bin/sshd -D -o Foo=bar", null);
    assert.equal(metrics.processes[0]?.comm, "sshd");
    assert.equal(metrics.processes[0]?.command, undefined);
  });
});
