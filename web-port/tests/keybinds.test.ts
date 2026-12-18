// Custom keybinds: the model behind the Keys popup (src/gd/keybinds.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionForKey, bindKey, defaultKeybinds, keyName, migrateKeybinds,
} from "../src/gd/keybinds.ts";

test("the defaults are the fixed keys the port has always used", () => {
  const b = defaultKeybinds();
  for (const k of ["Space", "ArrowUp", "KeyW"]) assert.equal(actionForKey(b, k), "jump");
  assert.equal(actionForKey(b, "KeyZ"), "placeCheckpoint");
  assert.equal(actionForKey(b, "KeyX"), "removeCheckpoint");
  assert.equal(actionForKey(b, "Escape"), "pause");
  assert.equal(actionForKey(b, "KeyQ"), null);
});

test("binding a key takes it away from the action that had it", () => {
  const b = defaultKeybinds();
  assert.ok(bindKey(b, "restart", 1, "KeyZ"));
  assert.deepEqual(b.restart, ["KeyR", "KeyZ"]);
  assert.deepEqual(b.placeCheckpoint, []);
  assert.equal(actionForKey(b, "KeyZ"), "restart");
});

test("a slot can be replaced or cleared, and never leaves a hole", () => {
  const b = defaultKeybinds();
  assert.ok(bindKey(b, "jump", 1, "KeyJ"));
  assert.deepEqual(b.jump, ["Space", "KeyJ", "KeyW"]);
  assert.ok(bindKey(b, "jump", 0, null));
  assert.deepEqual(b.jump, ["KeyJ", "KeyW"]);
  // a slot past the end appends
  assert.ok(bindKey(b, "pause", 2, "KeyP"));
  assert.deepEqual(b.pause, ["Escape", "KeyP"]);
});

test("Escape stays with Pause, and browser keys cannot be bound", () => {
  const b = defaultKeybinds();
  assert.equal(bindKey(b, "jump", 0, "Escape"), false);
  assert.equal(bindKey(b, "jump", 0, "F5"), false);
  assert.equal(bindKey(b, "jump", 0, "MetaLeft"), false);
  assert.deepEqual(b, defaultKeybinds());
});

test("a stored save is repaired rather than trusted", () => {
  assert.deepEqual(migrateKeybinds(undefined), defaultKeybinds());
  assert.deepEqual(migrateKeybinds("junk"), defaultKeybinds());
  const m = migrateKeybinds({
    jump: ["KeyJ", 7, "KeyJ", "F5", "KeyK", "KeyL", "KeyM"], restart: ["KeyZ"], bogus: ["KeyQ"],
  });
  assert.deepEqual(m.jump, ["KeyJ", "KeyK", "KeyL"]);
  assert.deepEqual(m.restart, ["KeyZ"]);
  // Z was claimed by restart, so the untouched default for placeCheckpoint gives it up
  assert.deepEqual(m.placeCheckpoint, []);
  assert.deepEqual(m.pause, ["Escape"]);
  assert.equal("bogus" in m, false);
});

test("keys are shown by a short name", () => {
  assert.equal(keyName("KeyW"), "W");
  assert.equal(keyName("Digit4"), "4");
  assert.equal(keyName("ArrowUp"), "Up");
  assert.equal(keyName("Numpad7"), "Num 7");
  assert.equal(keyName("F8"), "F8");
});

// --- the canvas pixel budget (src/engine/renderer.ts) ---
import { MAX_CANVAS_PIXELS, backingSize } from "../src/engine/renderer.ts";

test("the canvas follows the screen up to 2x and never passes the pixel budget", () => {
  assert.deepEqual(backingSize(0, 0, 2, false), { w: 1, h: 1 });
  assert.deepEqual(backingSize(1366, 768, 1, false), { w: 1366, h: 768 });
  assert.deepEqual(backingSize(960, 540, 2, false), { w: 1920, h: 1080 });
  // a 3x phone is drawn at 2x
  assert.deepEqual(backingSize(400, 200, 3, false), { w: 800, h: 400 });
  // 4K at 2x would be 33 million pixels
  const big = backingSize(3840, 2160, 2, false);
  assert.ok(big.w * big.h <= MAX_CANVAS_PIXELS);
  assert.ok(Math.abs(big.w / big.h - 16 / 9) < 0.01, "the shape is kept");
  // low detail: one canvas pixel per CSS pixel
  assert.deepEqual(backingSize(960, 540, 2, true), { w: 960, h: 540 });
});
