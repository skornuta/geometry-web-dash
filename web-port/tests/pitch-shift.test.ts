// An SFX trigger's pitch (key 405) changes how high the sound is and not how
// long it lasts — FMOD's pitch-shift DSP, `playEffectAdvanced` win 0x5739d.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pitchShift } from "../src/engine/pitchShift.ts";

const RATE = 44100;
function sine(hz: number, seconds: number): Float32Array {
  const x = new Float32Array(Math.round(RATE * seconds));
  for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * hz * i) / RATE);
  return x;
}
/** the frequency of a steady tone, from its upward zero crossings (the ends are left out) */
function pitchOf(x: Float32Array): number {
  const a = Math.floor(x.length * 0.1), b = Math.floor(x.length * 0.9);
  let n = 0;
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return (n * RATE) / (b - a);
}

for (const [name, factor] of [["an octave up", 2], ["two semitones up", 1.1225621], ["four semitones down", 2 ** (-4 / 12)], ["an octave down", 0.5]] as const) {
  test(`${name}: the tone moves and the length stays`, () => {
    const x = sine(440, 0.6), y = pitchShift(x, factor);
    assert.equal(y.length, x.length);
    const hz = pitchOf(y);
    assert.ok(Math.abs(hz / (440 * factor) - 1) < 0.02, `${hz.toFixed(1)} Hz, expected ${(440 * factor).toFixed(1)}`);
    let peak = 0, sum = 0;
    for (let i = 4000; i < y.length - 4000; i++) { peak = Math.max(peak, Math.abs(y[i])); sum += y[i] * y[i]; }
    assert.ok(peak < 1.3, `no blown-up samples (peak ${peak.toFixed(2)})`);
    const rms = Math.sqrt(sum / (y.length - 8000));
    assert.ok(rms > 0.5 && rms < 0.85, `about as loud as it was (rms ${rms.toFixed(2)})`);
  });
}

test("no pitch change hands the sound back untouched", () => {
  const x = sine(440, 0.2);
  assert.equal(pitchShift(x, 1), x);
  assert.equal(pitchShift(x, 0), x);
});

test("an SFX trigger hands its pitch on with the sound", async () => {
  const { parseLevelString } = await import("../src/gd/level.ts");
  const { buildTriggers, createRuntime, updateTriggers } = await import("../src/gd/triggers.ts");
  const fire = (extra: string) => {
    const level = parseLevelString(`kS38,|;1,3602,2,100,3,15,392,4394,406,0.5${extra};`);
    const list = buildTriggers(level), rt = createRuntime(level);
    updateTriggers(rt, list, 150, 1 / 240);
    return rt.songs[0];
  };
  assert.equal(fire(",405,-4").pitch, -4);
  assert.equal(fire("").pitch, undefined);
});
