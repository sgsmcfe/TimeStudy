export type MediaState = { time: number; duration: number; playing: boolean; rate: number; ready: boolean };
export const RATES = [0.25, 0.5, 1, 1.5, 2, 4];
export const FRAME_SEC = 1 / 30;

/**
 * Unified playback controller. Drives a real <video> element when attached,
 * otherwise a "virtual clock" (used by the built-in synthetic demo video).
 */
export class MediaController {
  private s: MediaState = { time: 0, duration: 0, playing: false, rate: 1, ready: false };
  private subs = new Set<() => void>();
  private el: HTMLVideoElement | null = null;
  private raf = 0;
  private last = 0;
  private live = false;
  private snapshot: MediaState = this.s;
  constructor(private now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {}

  get state(): MediaState { return this.snapshot; }
  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getSnapshot = () => this.snapshot;
  private emit() { this.snapshot = { ...this.s }; this.subs.forEach(f => f()); }

  get isVirtual() { return !this.el; }
  get isLive() { return this.live; }

  setLive(live: boolean) {
    this.live = live;
    this.s.ready = live || this.s.duration > 0 || !!this.el;
    this.emit();
  }

  setDuration(d: number) { this.s.duration = Number.isFinite(d) && d > 0 ? d : 0; this.s.ready = this.live || this.s.duration > 0 || !!this.el; this.s.time = Math.min(this.s.time, this.s.duration || this.s.time); this.emit(); }

  attach(el: HTMLVideoElement | null) {
    if (this.el === el) return;
    this.detachListeners();
    this.el = el;
    if (el) {
      el.playbackRate = this.s.rate;
      const sync = () => { if (this.el) { this.s.time = this.el.currentTime || 0; if (Number.isFinite(this.el.duration) && this.el.duration > 0) this.s.duration = this.el.duration; this.s.ready = true; this.emit(); } };
      const onPlay = () => { this.s.playing = true; this.loop(); this.emit(); };
      const onPause = () => { this.s.playing = false; sync(); };
      el.addEventListener('loadedmetadata', sync); el.addEventListener('timeupdate', sync);
      el.addEventListener('seeked', sync); el.addEventListener('play', onPlay); el.addEventListener('pause', onPause); el.addEventListener('ended', onPause);
      this.cleanup = () => { el.removeEventListener('loadedmetadata', sync); el.removeEventListener('timeupdate', sync); el.removeEventListener('seeked', sync); el.removeEventListener('play', onPlay); el.removeEventListener('pause', onPause); el.removeEventListener('ended', onPause); };
      if (el.readyState >= 1) sync();
    }
  }
  private cleanup: (() => void) | null = null;
  private detachListeners() { this.cleanup?.(); this.cleanup = null; this.stopLoop(); }

  /** Advance the virtual clock (exposed for deterministic tests). */
  tick(dtSec: number) {
    if (this.el || !this.s.playing) return;
    this.s.time += dtSec * this.s.rate;
    if (this.s.duration > 0 && this.s.time >= this.s.duration) { this.s.time = this.s.duration; this.s.playing = false; this.stopLoop(); }
    this.emit();
  }
  private loop() {
    this.stopLoop(); this.last = this.now();
    if (typeof requestAnimationFrame === 'undefined') return;
    const step = () => {
      const t = this.now();
      if (this.el) { this.s.time = this.el.currentTime || 0; this.emit(); } else this.tick((t - this.last) / 1000);
      this.last = t;
      if (this.s.playing) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  private stopLoop() { if (this.raf && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.raf); this.raf = 0; }

  play() {
    if (this.el) { void this.el.play()?.catch(() => {}); return; }
    if (this.s.duration > 0 && this.s.time >= this.s.duration) this.s.time = 0;
    this.s.playing = true; this.loop(); this.emit();
  }
  pause() {
    if (this.el) { this.el.pause(); return; }
    this.s.playing = false; this.stopLoop(); this.emit();
  }
  toggle() { (this.s.playing ? this.pause() : this.play()); }
  seek(t: number) {
    const max = this.s.duration > 0 ? this.s.duration : Infinity;
    const v = Math.min(max, Math.max(0, Number.isFinite(t) ? t : 0));
    this.s.time = v;
    if (this.el) { try { this.el.currentTime = v; } catch { /* not ready */ } }
    this.emit();
  }
  skip(delta: number) { this.seek(this.s.time + delta); }
  step(dir: 1 | -1) { this.pause(); this.skip(dir * FRAME_SEC); }
  setRate(r: number) {
    this.s.rate = RATES.includes(r) ? r : Math.min(4, Math.max(0.25, Number.isFinite(r) ? r : 1));
    if (this.el) this.el.playbackRate = this.s.rate;
    this.emit();
  }
  dispose() { this.detachListeners(); this.subs.clear(); }
}
