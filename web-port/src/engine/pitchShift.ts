// A sound's pitch changed without changing how long it lasts.
//
// `FMODAudioEngine::playEffectAdvanced` (win 0x56f30) gives an SFX trigger's
// sound two separate controls: its speed (key 404) is the channel's
// `setPitch` — faster and higher together — while its pitch (key 405) is an
// FMOD pitch-shift DSP (`createDSPByType(13)`, 0x5739d-0x573f0) that raises or
// lowers the sound and leaves its length alone. The DSP is only added for a
// factor above 0 that is not 1.
//
// APPROXIMATION: FMOD's shifter is FFT-based; this one stretches the sound in
// time by overlapping windows where they line up best (WSOLA) and then
// resamples it back to its length. Same pitch and length, different artefacts.

const WINDOW = 1024, HOP = WINDOW / 4, SEARCH = 128, STRIDE = 4;

/** `x` stretched to about `factor` times its length, pitch unchanged */
function stretch(x: Float32Array, factor: number): Float32Array {
  const n = x.length, outLen = Math.max(1, Math.round(n * factor));
  const out = new Float32Array(outLen + WINDOW), norm = new Float32Array(outLen + WINDOW);
  const win = new Float32Array(WINDOW);
  for (let i = 0; i < WINDOW; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW);
  const at = (i: number) => (i >= 0 && i < n ? x[i] : 0);
  /** where the last window was taken from: the next should continue it */
  let prev = 0;
  for (let o = 0; o < outLen; o += HOP) {
    const ideal = Math.round(o / factor);
    let best = ideal;
    if (o > 0) {
      const want = prev + HOP;
      let top = -Infinity;
      for (let d = -SEARCH; d <= SEARCH; d++) {
        const c = ideal + d;
        let s = 0;
        for (let i = 0; i < WINDOW; i += STRIDE) s += at(c + i) * at(want + i);
        if (s > top) { top = s; best = c; }
      }
    }
    for (let i = 0; i < WINDOW; i++) { out[o + i] += at(best + i) * win[i]; norm[o + i] += win[i]; }
    prev = best;
  }
  for (let i = 0; i < outLen; i++) if (norm[i] > 1e-3) out[i] /= norm[i];
  return out.subarray(0, outLen);
}

/** `x` with its pitch multiplied by `factor`, the same number of samples long */
export function pitchShift(x: Float32Array, factor: number): Float32Array {
  if (!(factor > 0) || factor === 1 || x.length < WINDOW * 2) return x;
  const y = stretch(x, factor), out = new Float32Array(x.length);
  for (let i = 0; i < out.length; i++) {
    const p = i * factor, j = Math.floor(p), f = p - j;
    const a = j < y.length ? y[j] : 0, b = j + 1 < y.length ? y[j + 1] : 0;
    out[i] = a + (b - a) * f;
  }
  return out;
}
