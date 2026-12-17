// The account's cloud copy (src/gd/cloudSave.ts): what a Save packs and what a
// Load brings back. Progress only goes up; settings, icons, keys and Giga-Hack
// options are the saved copy's.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as save from "../src/gd/save.ts";
import { mergeCloud, packCloud } from "../src/gd/cloudSave.ts";
import { gigaHack, goldenBest, setGigaHack } from "../src/gd/gigahack.ts";

test("a Load brings the saved copy's icons, settings, keys and Giga-Hack options, and keeps the better progress", () => {
  // the device that saves
  save.loadFrom(null);
  const a = save.save();
  a.icons.cube = 7; a.icons.col1 = 12; a.icons.glow = true;
  a.settings.musicVolume = 0.25; a.settings.showTime = true;
  a.keybinds.jump = ["KeyK"];
  a.levels["1"] = { normal: 40, practice: 100, coins: [0], attempts: 9, jumps: 50 };
  setGigaHack({ noclipTint: true, goldenBest: false });
  const packed = packCloud();

  // another device, with its own choices and more progress on the same level
  save.loadFrom(null);
  const b = save.save();
  b.icons.cube = 2;
  b.levels["1"] = { normal: 75, practice: 10, coins: [2], attempts: 3, jumps: 80 };
  setGigaHack({ noclipTint: false, goldenBest: true });

  mergeCloud(packed);
  const m = save.save();
  assert.equal(m.icons.cube, 7);
  assert.equal(m.icons.col1, 12);
  assert.equal(m.icons.glow, true);
  assert.equal(m.settings.musicVolume, 0.25);
  assert.equal(m.settings.showTime, true);
  assert.deepEqual(m.keybinds.jump, ["KeyK"]);
  assert.deepEqual(m.levels["1"], { normal: 75, practice: 100, coins: [0, 2], attempts: 9, jumps: 80 });
  assert.equal(gigaHack().noclipTint, true);
  assert.equal(gigaHack().goldenBest, false);
  setGigaHack({ noclipTint: false, goldenBest: true });
  save.loadFrom(null);
});

test("a copy without settings or Giga-Hack options leaves this browser's alone", () => {
  save.loadFrom(null);
  save.save().icons.ship = 4;
  setGigaHack({ noShake: true });
  mergeCloud(JSON.stringify({ v: 1, save: { levels: { "2": { normal: 100 } } } }));
  assert.equal(save.save().icons.ship, 4);
  assert.equal(save.save().levels["2"].normal, 100);
  assert.equal(gigaHack().noShake, true);
  setGigaHack({ noShake: false });
  save.loadFrom(null);
});

test("Golden Best: gold only past the saved best, in normal mode, on a level not yet beaten", () => {
  assert.equal(gigaHack().goldenBest, true); // on by default
  assert.equal(goldenBest(true, 41.2, 40, false), true);
  assert.equal(goldenBest(true, 40.9, 40, false), false);
  assert.equal(goldenBest(true, 41.2, 40, true), false);
  assert.equal(goldenBest(false, 41.2, 40, false), false);
  assert.equal(goldenBest(true, 50, 100, false), false);
});
