import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { controlPathFor, ensureSocketDir, SOCKET_DIR } from "../server/collectors/exec.ts";
import { assertSafeSshTarget, isSafeHost, isSafeIdentityFile, isSafeService, isSafeUser } from "../server/safe.ts";

describe("ssh safety", () => {
  test("rejects injection and path traversal in SSH identity fields", () => {
    assert.equal(isSafeHost("omen"), true);
    assert.equal(isSafeHost("100.64.12.8"), true);
    assert.equal(isSafeHost("../../../../tmp/evil"), false);
    assert.equal(isSafeHost("omen;reboot"), false);
    assert.equal(isSafeHost("foo/bar"), false);
    assert.equal(isSafeUser("palash"), true);
    assert.equal(isSafeUser("palash;id"), false);
    assert.equal(isSafeService("t3-code"), true);
    assert.equal(isSafeService("nginx; reboot"), false);
    assert.throws(() => assertSafeSshTarget("palash", "../etc", 22));
    assert.equal(isSafeIdentityFile("/home/palash/.ssh/id_ed25519"), true);
    assert.equal(isSafeIdentityFile("~/.ssh/id_ed25519"), true);
    assert.equal(isSafeIdentityFile("-oProxyCommand=id"), false);
    assert.equal(isSafeIdentityFile("id_ed25519\n-oProxyCommand=id"), false);
    assert.equal(isSafeIdentityFile("../../etc/passwd"), false);
    assert.equal(isSafeIdentityFile("/tmp/id;reboot"), false);
  });

  test("control sockets stay inside data/ssh with 0700", () => {
    ensureSocketDir();
    const mode = statSync(SOCKET_DIR).mode & 0o777;
    assert.equal(mode, 0o700);
    const path = controlPathFor("palash", "omen", 22);
    assert.equal(path.startsWith(SOCKET_DIR), true);
    assert.equal(path.includes(".."), false);
    assert.throws(() => controlPathFor("palash", "../../../../tmp/evil", 22));
  });

  test("temp dirs are not used as a stand-in for unsanitized hosts", () => {
    const dir = mkdtempSync(join(tmpdir(), "tnm-"));
    assert.equal(dir.includes("data/ssh"), false);
  });
});
