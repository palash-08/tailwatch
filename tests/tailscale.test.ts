import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { namesMatch, normalizeName, pathOf } from "../server/collectors/tailscale.ts";

describe("tailscale matching", () => {
  test("normalizes MagicDNS names to the first label", () => {
    assert.equal(normalizeName("oneplus-12.tailnet.ts.net."), "oneplus-12");
    assert.equal(normalizeName("Galaxy-S22"), "galaxy-s22");
  });

  test("requires exact host labels so aws does not match jaws-server", () => {
    assert.equal(namesMatch("aws", "aws"), true);
    assert.equal(namesMatch("aws", "aws.tailnet.ts.net"), true);
    assert.equal(namesMatch("aws", "jaws-server"), false);
    assert.equal(namesMatch("rpi", "pi"), false);
    assert.equal(namesMatch("omen", "omen-pc"), false);
  });

  test("classifies direct vs DERP paths", () => {
    assert.equal(pathOf("192.168.1.9:41641", "blr"), "direct");
    assert.equal(pathOf("", "blr"), "derp");
    assert.equal(pathOf(undefined, undefined), "unknown");
  });
});
