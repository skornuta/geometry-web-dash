import { keptFetch } from "../gd/deviceCache.ts";
import { pitchShift } from "./pitchShift.ts";
import { ASSET } from "../assetBase.ts";
// WebAudio: music (streamed, one at a time) + sfx (decoded buffers).
/** the menu song and where its place is kept between page loads */
const MENU_TRACK = `${ASSET}menuLoop.mp3`;
const MENU_KEY = "gd-menu-music";
/** a screen change reloads the page in well under this; later than that the song restarts */
const MENU_RESUME_MS = 6000;

/**
 * `FMODAudioEngine::pitchForIdx` (win 0x569e0): a float table for -12..12
 * semitones, 1 outside it; +2 is stored as 1.1225621, not 2^(2/12).
 */
export function pitchForIdx(i: number): number {
  if (!(i >= -12 && i <= 12) || i !== Math.trunc(i)) return 1;
  if (i === 2) return Math.fround(1.1225621);
  return Math.fround(Math.pow(2, i / 12));
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  /** taps the music before its volume — see `musicPeak` */
  private meter: AnalyserNode | null = null;
  private meterBuf: Float32Array | null = null;
  private sfxGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  musicVolume = 1;
  sfxVolume = 1;
  /** seconds into the current music track */
  musicTime = 0;
  private musicStartedAt = 0;
  private suspended = false;
  private musicRequest = 0;

  /**
   * Starts at the saved volumes: `FMODAudioEngine` loads `bgVolume` /
   * `sfxVolume` from the save before any scene exists, so a scene that never
   * opens the settings still plays at the player's levels.
   */
  constructor(volumes?: { musicVolume: number; sfxVolume: number }) {
    if (volumes) {
      this.musicVolume = volumes.musicVolume;
      this.sfxVolume = volumes.sfxVolume;
    }
  }

  /** must be called from a user gesture */
  ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.ctx.destination);
      this.meter = this.ctx.createAnalyser();
      this.meter.fftSize = 1024;
      this.meterBuf = new Float32Array(this.meter.fftSize);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.ctx.destination);
      this.musicGain.gain.value = this.musicVolume;
      this.sfxGain.gain.value = this.sfxVolume;
    }
    if (!this.suspended && this.ctx.state === "suspended") void this.ctx.resume();
  }

  private loading = new Map<string, Promise<AudioBuffer>>();

  async load(url: string): Promise<AudioBuffer> {
    this.ensure();
    const cached = this.buffers.get(url);
    if (cached) return cached;
    const pending = this.loading.get(url);
    if (pending) return pending;
    const result = this.decode(url).finally(() => this.loading.delete(url));
    this.loading.set(url, result);
    return result;
  }

  private async decode(url: string): Promise<AudioBuffer> {
    const res = await keptFetch(url);
    // a missing file must not reach the decoder: the dev server answers an unknown
    // path with index.html (200), which would only fail later as a decode error
    if (!res.ok) throw new Error(`audio ${url}: HTTP ${res.status}`);
    const data = await res.arrayBuffer();
    const buf = await this.ctx!.decodeAudioData(data);
    this.buffers.set(url, buf);
    // a decoded song is tens of megabytes: a level with dozens of them keeps
    // only the latest few decoded (the files themselves stay in the HTTP cache)
    if (buf.duration > 30) {
      this.longBuffers = this.longBuffers.filter((u) => u !== url);
      this.longBuffers.push(url);
      while (this.longBuffers.length > 6) {
        const old = this.buffers.get(this.longBuffers.shift()!);
        for (const [k, v] of this.buffers) if (v === old) this.buffers.delete(k);
      }
    }
    return buf;
  }
  private longBuffers: string[] = [];

  /**
   * Download songs ahead of time, two at a time, without decoding them: the
   * browser's cache then answers when a Song trigger asks. `sets` holds each
   * song's sources in order, as `loadAny` takes them.
   */
  prefetch(sets: string[][]) {
    const queue = sets.filter((s) => s.length && !this.buffers.has(s[0]) && !this.prefetched.has(s[0]));
    for (const s of queue) this.prefetched.add(s[0]);
    const next = async (): Promise<void> => {
      const s = queue.shift();
      if (!s) return;
      for (const url of s) {
        try {
          const res = await keptFetch(url);
          if (res.ok && /audio|octet-stream|ogg|mpeg/.test(res.headers.get("Content-Type") ?? "")) { await res.arrayBuffer(); break; }
          await res.body?.cancel();
        } catch { /* the next source, or none */ }
      }
      return next();
    };
    void next(); void next();
  }
  private prefetched = new Set<string>();

  /**
   * The first of `urls` that loads — a bundled file, then where it can be
   * downloaded from. Remembered under the first URL, so the second lookup of a
   * sound that only the fallback has does not ask for the bundled file again.
   */
  private missing = new Set<string>();
  async loadAny(urls: string | string[]): Promise<AudioBuffer> {
    if (typeof urls === "string") return this.load(urls);
    const cached = this.buffers.get(urls[0]);
    if (cached) return cached;
    // a sound that is nowhere stays silent without asking again each time it fires
    if (this.missing.has(urls[0])) throw new Error(`audio ${urls[0]}: not available`);
    let last: unknown = new Error("no audio source");
    for (const url of urls) {
      try {
        const buf = await this.load(url);
        this.buffers.set(urls[0], buf);
        return buf;
      } catch (e) { last = e; }
    }
    this.missing.add(urls[0]);
    throw last;
  }

  private musicUrl: string | null = null;

  /**
   * The menu song (`menuLoop.mp3`) loops, and carries on across the menu screens.
   * Every screen is its own page load here, so leaving one writes where the song
   * had got to (`leaveMenuMusic`) and the next picks it up at that point plus the
   * wall-clock time since — as if it had never stopped, even when the browser makes
   * it wait for the first click before any sound can start.
   */
  playMenuMusic(url = MENU_TRACK): Promise<void> {
    let at = 0;
    try {
      const s = JSON.parse(sessionStorage.getItem(MENU_KEY) ?? "null") as { url: string; pos: number; at: number } | null;
      const gap = s ? Date.now() - s.at : Infinity;
      if (s && s.url === url && gap >= 0 && gap < MENU_RESUME_MS) at = s.pos + gap / 1000;
    } catch { /* no storage: start from the top */ }
    // the offset is read once the track has decoded, so the decode time counts too
    const t0 = Date.now();
    return this.playMusic(url, () => at + (Date.now() - t0) / 1000, true);
  }

  /**
   * leaving a menu screen: remember the song's place, then stop it. Going into a
   * level (`keep = false`) forgets it instead — coming back to the menus starts the
   * song again from the top, as the game does after a level.
   */
  leaveMenuMusic(keep = true) {
    try {
      if (!keep) sessionStorage.removeItem(MENU_KEY);
      else if (this.ctx && this.musicSource && this.musicUrl) {
        const dur = this.buffers.get(this.musicUrl)?.duration ?? 0;
        let pos = this.ctx.currentTime - this.musicStartedAt;
        if (dur > 0) pos %= dur;
        sessionStorage.setItem(MENU_KEY, JSON.stringify({ url: this.musicUrl, pos, at: Date.now() }));
      }
    } catch { /* storage unavailable */ }
    this.stopMusic();
  }

  /** URLs that already logged a load failure, so a missing file warns once, not per call */
  private failed = new Set<string>();
  private warnOnce(url: string, e: unknown) {
    if (this.failed.has(url)) return;
    this.failed.add(url);
    console.warn(`audio: could not load ${url}`, e);
  }

  async playMusic(url: string, startAt: number | (() => number) = 0, loop = false) {
    this.ensure();
    this.stopMusic();
    const request = this.musicRequest;
    let buf: AudioBuffer;
    try {
      buf = await this.load(url);
    } catch (e) {
      // a failed track leaves silence (the previous one was already stopped); say so once
      this.warnOnce(url, e);
      return;
    }
    // A restart or stop while decoding invalidates this request.
    if (request !== this.musicRequest) return;
    let offset = Math.max(0, typeof startAt === "function" ? startAt() : startAt);
    // a looping track picks up wherever the wall clock says it has got to
    if (loop && buf.duration > 0) offset %= buf.duration;
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    this.musicUrl = url;
    // the level's music is channel 0, with a gain of its own for Edit Song triggers
    const own = this.ctx!.createGain();
    src.connect(own);
    own.connect(this.musicGain!);
    src.connect(this.meter!);
    if (this.musicRate !== 1) src.playbackRate.value = this.musicRate;
    src.start(0, offset);
    this.channels.set(0, { src, gain: own });
    this.musicSource = src;
    this.musicStartedAt = this.ctx!.currentTime - offset;
  }

  /**
   * The music's current peak level, 0..1, as `FMODAudioEngine::updateMetering`
   * reads it (m1 0x35dd20): the output peak divided by the music volume —
   * here taken before the volume is applied, over the last ~21 ms.
   * APPROXIMATION (FIDELITY A51): FMOD meters the whole output (sound effects
   * too) and averages the two channels' peaks; this reads the music alone,
   * down-mixed. 0 while nothing plays or the audio is suspended.
   */
  musicPeak(): number {
    if (!this.meter || !this.meterBuf || !this.musicSource || this.suspended) return 0;
    this.meter.getFloatTimeDomainData(this.meterBuf as Float32Array<ArrayBuffer>);
    let m = 0;
    for (const v of this.meterBuf) { const a = v < 0 ? -v : v; if (a > m) m = a; }
    return m;
  }

  /** Song trigger channels: what is playing on each (`FMODAudioEngine`'s music channels) */
  private channels = new Map<number, { src: AudioBufferSourceNode; gain: GainNode }>();
  private channelRequest = 0;

  /**
   * A Song trigger's playback (`FMODAudioEngine::playMusic`, win 0x05aaa0):
   * the song starts on `channel`, replacing what was there — channel 0 is the
   * level's own music. `speed` is in semitones, the times in milliseconds;
   * an `end` of 0 plays to the end of the song.
   */
  async playChannel(
    channel: number, url: string | string[],
    o: { volume: number; speed: number; start: number; end: number; fadeIn: number; fadeOut: number; loop: boolean; proxKey?: string; proxGain?: number },
  ) {
    this.ensure();
    const request = this.channelRequest;
    let buf: AudioBuffer;
    const asked = this.ctx!.currentTime;
    try { buf = await this.loadAny(url); } catch (e) { this.warnOnce(typeof url === "string" ? url : url[0], e); return; }
    if (request !== this.channelRequest) return;
    if (channel === 0) { try { this.musicSource?.stop(); } catch { /* not started */ } this.musicSource = null; }
    this.stopChannel(channel);
    const ctx = this.ctx!, now = ctx.currentTime;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = pitchForIdx(o.speed);
    const to = o.end > 0 ? Math.min(o.end / 1000, buf.duration) : buf.duration;
    // A song that had to be fetched first joins where it would be by now, so it
    // stays in step with the level (the game has every song on disk before play).
    const late = o.loop ? 0 : Math.max(0, now - asked) * src.playbackRate.value;
    const from = Math.min(Math.max(0, o.start / 1000) + (late > 0.05 ? late : 0), buf.duration);
    if (!o.loop && from >= to) return;
    src.loop = o.loop;
    if (o.loop) { src.loopStart = from; src.loopEnd = to; }
    // the volume is capped at 2 (`playEffectAdvanced` win 0x571bc)
    o = { ...o, volume: Math.min(2, o.volume) };
    const fadeIn = o.fadeIn / 1000, fadeOut = o.fadeOut / 1000;
    const span = Math.max(0, to - from) / src.playbackRate.value;
    gain.gain.setValueAtTime(fadeIn > 0 ? 0 : o.volume, now);
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(o.volume, now + fadeIn);
    if (!o.loop && fadeOut > 0 && span > fadeOut) {
      gain.gain.setValueAtTime(o.volume, now + span - fadeOut);
      gain.gain.linearRampToValueAtTime(0, now + span);
    }
    src.connect(gain);
    gain.connect(this.proxNode(o, this.musicGain!));
    if (o.loop) src.start(0, from); else src.start(0, from, Math.max(0, to - from));
    this.channels.set(channel, { src, gain });
  }

  /**
   * An Edit Song trigger (`sub_242130`): stop the channel, or ease its volume
   * and / or pitch to new values over `dur` seconds.
   */
  editChannel(channel: number, o: { stop: boolean; volume?: number; speed?: number; dur: number }) {
    const c = this.channels.get(channel);
    if (!c || !this.ctx) return;
    if (o.stop) {
      if (channel === 0) this.musicSource = null;
      this.stopChannel(channel);
      return;
    }
    const now = this.ctx.currentTime, at = now + Math.max(0, o.dur);
    if (o.volume !== undefined) {
      c.gain.gain.cancelScheduledValues(now);
      c.gain.gain.setValueAtTime(c.gain.gain.value, now);
      c.gain.gain.linearRampToValueAtTime(o.volume, at);
    }
    if (o.speed !== undefined) {
      c.src.playbackRate.cancelScheduledValues(now);
      c.src.playbackRate.setValueAtTime(c.src.playbackRate.value, now);
      c.src.playbackRate.linearRampToValueAtTime(pitchForIdx(o.speed), at);
    }
  }

  /**
   * A sound with a proximity volume goes through a gain of its own, the
   * game's per-channel multiplier: the scene sets it every frame
   * (`setProximity`), apart from the trigger's volume that Edit triggers ease.
   * A new sound on the same key replaces the old one's entry.
   */
  private prox = new Map<string, GainNode>();
  private proxNode(o: { proxKey?: string; proxGain?: number }, bus: GainNode): AudioNode {
    if (!o.proxKey) return bus;
    const mod = this.ctx!.createGain();
    mod.gain.value = o.proxGain ?? 1;
    mod.connect(bus);
    this.prox.set(o.proxKey, mod);
    return mod;
  }
  setProximity(key: string, v: number) {
    const mod = this.prox.get(key);
    if (mod) mod.gain.value = Number.isFinite(v) ? v : 0;
  }
  clearProximity() { this.prox.clear(); }

  /** SFX trigger sounds still playing, with what an Edit SFX trigger finds them by */
  private sounds: { src: AudioBufferSourceNode; gain: GainNode; groups: number[]; sfxGroup: number; uniqueId: number; key?: number }[] = [];

  /** sounds already shifted, by buffer and semitones */
  private shifted = new WeakMap<AudioBuffer, Map<number, AudioBuffer>>();

  /** `buf` at an SFX trigger's pitch (key 405) — see `pitchShift.ts`; the factor is `pitchForIdx` */
  private pitched(buf: AudioBuffer, semitones: number): AudioBuffer {
    const factor = pitchForIdx(semitones);
    if (factor === 1) return buf;
    let byPitch = this.shifted.get(buf);
    if (!byPitch) this.shifted.set(buf, (byPitch = new Map()));
    let out = byPitch.get(semitones);
    if (!out) {
      out = this.ctx!.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
      for (let c = 0; c < buf.numberOfChannels; c++) out.getChannelData(c).set(pitchShift(buf.getChannelData(c), factor));
      byPitch.set(semitones, out);
    }
    return out;
  }

  /** an SFX trigger's sound (`sub_17bcc0`): like `playChannel`, through the effects volume */
  async playSound(
    url: string | string[],
    o: { volume: number; speed: number; start: number; end: number; fadeIn: number; fadeOut: number; loop: boolean; proxKey?: string; proxGain?: number; pitch?: number },
    tag: { groups: number[]; sfxGroup: number; uniqueId: number; unique: boolean; key?: number; override?: boolean },
  ) {
    this.ensure();
    const request = this.channelRequest;
    let buf: AudioBuffer;
    try { buf = await this.loadAny(url); } catch (e) { this.warnOnce(typeof url === "string" ? url : url[0], e); return; }
    if (request !== this.channelRequest) return;
    if (o.pitch) buf = this.pitched(buf, o.pitch);
    // unique (415): a sound already playing under the same key (416, else
    // the trigger's own id) keeps playing and the new one is dropped, unless
    // override (420) stops the old one first (`sub_17bcc0` win 0x17c151)
    if (tag.unique && tag.key !== undefined) {
      const old = this.sounds.filter((x) => x.key === tag.key);
      if (old.length && !tag.override) return;
      for (const x of old) { try { x.src.stop(); } catch { /* not started */ } }
      this.sounds = this.sounds.filter((x) => !old.includes(x));
    }
    const ctx = this.ctx!, now = ctx.currentTime;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = pitchForIdx(o.speed);
    const from = Math.min(Math.max(0, o.start / 1000), buf.duration);
    const to = o.end > 0 ? Math.min(o.end / 1000, buf.duration) : buf.duration;
    src.loop = o.loop;
    if (o.loop) { src.loopStart = from; src.loopEnd = to; }
    // the volume is capped at 2 (`playEffectAdvanced` win 0x571bc)
    o = { ...o, volume: Math.min(2, o.volume) };
    const fadeIn = o.fadeIn / 1000, fadeOut = o.fadeOut / 1000;
    const span = Math.max(0, to - from) / src.playbackRate.value;
    gain.gain.setValueAtTime(fadeIn > 0 ? 0 : o.volume, now);
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(o.volume, now + fadeIn);
    if (!o.loop && fadeOut > 0 && span > fadeOut) {
      gain.gain.setValueAtTime(o.volume, now + span - fadeOut);
      gain.gain.linearRampToValueAtTime(0, now + span);
    }
    src.connect(gain);
    gain.connect(this.proxNode(o, this.sfxGain!));
    const entry = { src, gain, groups: tag.groups, sfxGroup: tag.sfxGroup, uniqueId: tag.uniqueId, key: tag.key };
    src.onended = () => { this.sounds = this.sounds.filter((x) => x !== entry); };
    if (o.loop) src.start(0, from); else src.start(0, from, Math.max(0, to - from));
    this.sounds.push(entry);
  }

  /** an Edit SFX trigger: the sounds its target names are stopped or eased */
  editSounds(
    target: { sfxGroup: number; uniqueId: number; byGroup: number; groups: number[] },
    o: { stop: boolean; volume?: number; speed?: number; dur: number },
  ) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, at = now + Math.max(0, o.dur);
    for (const x of [...this.sounds]) {
      const hit = (target.byGroup > 0 && x.groups.includes(target.byGroup))
        || (target.sfxGroup > 0 && x.sfxGroup === target.sfxGroup)
        || (target.uniqueId > 0 && x.uniqueId === target.uniqueId);
      if (!hit) continue;
      if (o.stop) {
        try { x.src.stop(); } catch { /* not started */ }
        this.sounds = this.sounds.filter((y) => y !== x);
        continue;
      }
      if (o.volume !== undefined) {
        x.gain.gain.cancelScheduledValues(now);
        x.gain.gain.setValueAtTime(x.gain.gain.value, now);
        x.gain.gain.linearRampToValueAtTime(o.volume, at);
      }
      if (o.speed !== undefined) {
        x.src.playbackRate.cancelScheduledValues(now);
        x.src.playbackRate.setValueAtTime(x.src.playbackRate.value, now);
        x.src.playbackRate.linearRampToValueAtTime(pitchForIdx(o.speed), at);
      }
    }
  }

  /** fetch and decode a song ahead of the trigger that plays it (key 399) */
  prepare(url: string | string[]) { this.ensure(); void this.loadAny(url).catch((e) => this.warnOnce(typeof url === "string" ? url : url[0], e)); }

  private stopChannel(channel: number) {
    const c = this.channels.get(channel);
    if (!c) return;
    try { c.src.stop(); } catch { /* not started */ }
    this.channels.delete(channel);
  }

  /** the music's playback rate (a mod-menu speedhack); 1 is normal */
  private musicRate = 1;
  setMusicRate(rate: number) {
    if (rate === this.musicRate) return;
    this.musicRate = rate;
    if (this.musicSource) this.musicSource.playbackRate.value = rate;
  }

  stopMusic() {
    this.channelRequest++;
    for (const ch of [...this.channels.keys()]) this.stopChannel(ch);
    for (const x of this.sounds) { try { x.src.stop(); } catch { /* not started */ } }
    this.sounds = [];
    this.musicRequest++;
    try { this.musicSource?.stop(); } catch { /* not started */ }
    this.musicSource = null;
  }

  /** "running" | "suspended" | "closed" | "none" — tooling/debug only */
  get state(): string {
    return this.ctx?.state ?? "none";
  }

  /**
   * Freeze / unfreeze all audio for the pause menu.
   *
   * Suspending the whole `AudioContext` rather than stopping the music source
   * is what makes this resumable: a `BufferSource` cannot be restarted once
   * stopped, so pausing that way would mean reloading the track and seeking to
   * an offset. Suspending also stops `ctx.currentTime` advancing, so
   * `musicStartedAt` stays correct across the pause and `updateMusicTime()`
   * does not jump. Sound effects freeze with it, which is what you want while
   * a menu is up.
   */
  async setSuspended(suspended: boolean) {
    this.suspended = suspended;
    if (!this.ctx) return;
    try {
      // Queue every transition, including a resume while suspend is pending.
      if (suspended) await this.ctx.suspend();
      else await this.ctx.resume();
    } catch { /* context may be closed or mid-transition */ }
  }

  updateMusicTime() {
    if (this.ctx && this.musicSource) this.musicTime = this.ctx.currentTime - this.musicStartedAt;
  }

  async playSfx(url: string, volume = 1) {
    this.ensure();
    let buf: AudioBuffer;
    try {
      buf = await this.load(url);
    } catch (e) {
      this.warnOnce(url, e);
      return;
    }
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    const g = this.ctx!.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain!);
    src.start();
  }

  setMusicVolume(v: number) {
    this.musicVolume = v;
    if (this.musicGain) this.musicGain.gain.value = v;
  }
  setSfxVolume(v: number) {
    this.sfxVolume = v;
    if (this.sfxGain) this.sfxGain.gain.value = v;
  }
}
