import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANGELOG, hasUnseen, isNewerBuild } from "../src/updates.ts";

test("the update badge shows until the newest entry has been opened", () => {
  assert.equal(hasUnseen(null), true, "a first visit has news");
  assert.equal(hasUnseen(CHANGELOG[0].id), false);
  assert.equal(hasUnseen("an-older-id"), true);
  assert.equal(new Set(CHANGELOG.map((e) => e.id)).size, CHANGELOG.length, "ids are unique");
});

test("a refresh is offered only for a different live build, never on the dev server", () => {
  assert.equal(isNewerBuild("20261211120000", "20261211130000"), true);
  assert.equal(isNewerBuild("20261211120000", "20261211120000"), false);
  assert.equal(isNewerBuild("20261211120000", undefined), false);
  assert.equal(isNewerBuild("dev", "20261211130000"), false);
});
