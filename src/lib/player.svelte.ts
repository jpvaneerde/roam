// The player: a queue of tracks played through <audio>.
// Original files seek natively (HTTP ranges). Transcodes are a live stream: seeking asks the
// server again from that point (?t=seconds), and the position is that offset + the element's time.

import { api, art, type MixRules, type PlayInfo, type Quality, type Track } from './server';
import { session } from './session.svelte';
import { libraries } from './library.svelte';
import { IOS, outputs, watchOutputs } from './outputs.svelte';

/** A device playing for us (Google Cast). While attached, controls go there and <audio> stays quiet. */
export interface RemoteTarget {
  loadFrom(index: number, at: number, autoplay: boolean): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  /** The queue changed around the current track. */
  resync(): void;
  /** Ask the device what it plays right now (the app came back to the front). */
  wake?(): void;
}

/** A radio: the queue never runs out; more songs like the start are added as you listen. */
export interface Radio {
  label: string;
  rules: MixRules;
}

type Repeat = 'off' | 'all' | 'one';

interface Saved {
  tracks: Track[];
  index: number;
  position: number;
  shuffle: boolean;
  repeat: Repeat;
  unshuffled?: string[] | null;
  radio?: Radio | null;
  savedAt: number;
}

const LOCAL_KEY = 'roam.queue';

class Player {
  queue = $state<Track[]>([]);
  index = $state(-1);
  playing = $state(false);
  buffering = $state(false);
  /** Seconds into the current track. */
  position = $state(0);
  shuffle = $state(false);
  repeat = $state<Repeat>('off');
  volume = $state(1);
  muted = $state(false);
  error = $state<string | null>(null);
  /**
   * The browser wouldn't start the sound by itself (phones need a tap on the page first, e.g. after
   * the app reloaded and a jam or "listen along" wanted to carry on). The first tap anywhere starts it.
   */
  blocked = $state(false);
  private unblock: (() => void) | null = null;
  info = $state<PlayInfo | null>(null);
  /** The full-screen now-playing view. */
  expanded = $state(false);
  radio = $state<Radio | null>(null);
  /** Sleep timer: stop at this time, or at the end of the track. */
  sleep = $state<{ until: number | null; endOfTrack: boolean } | null>(null);
  remote: RemoteTarget | null = null;
  /**
   * Set while this app hosts a jam: "Play" on an album, a mix or a song then plays it in the jam
   * (right away, keeping everyone's requests) instead of replacing the jam's queue. Returns true
   * when it took the songs.
   */
  jamTakes: ((tracks: Track[]) => boolean) | null = null;
  /** Called when the listener starts something themselves (ends "listen along"). */
  onTakeover: (() => void) | null = null;
  /** Open the now-playing view with this beside it (set just before expanding). */
  openSide: 'queue' | 'lyrics' | null = null;

  current = $derived(this.index >= 0 ? (this.queue[this.index] ?? null) : null);
  duration = $derived((this.current?.duration ?? 0) / 1000);
  hasNext = $derived(this.index < this.queue.length - 1 || (this.repeat === 'all' && this.queue.length > 0) || !!this.radio);
  hasPrev = $derived(this.index > 0);

  private audio: HTMLAudioElement | null = null;
  /** The next track, loading in the background. */
  private next: { id: string; el: HTMLAudioElement; info: PlayInfo } | null = null;
  private offset = 0;
  private reported = false;
  private loadSeq = 0;
  private unshuffled: string[] | null = null;
  private saveTimer: number | undefined;

  constructor() {
    try {
      this.volume = Number(localStorage.getItem('roam.volume') ?? 1);
    } catch {
      /* ignore */
    }
  }

  /* ---------- starting things ---------- */

  /** Play a list of tracks, starting at `start`. Stops a radio. */
  async playList(tracks: Track[], start = 0, opts: { shuffle?: boolean; radio?: Radio; follow?: boolean } = {}) {
    if (!tracks.length) return;
    if (!opts.follow && this.jamTakes) {
      const order = opts.shuffle ? [...tracks].sort(() => Math.random() - 0.5) : tracks.slice(Math.max(0, start));
      if (this.jamTakes(order.slice(0, 200))) return;
    }
    if (!opts.follow) this.onTakeover?.();
    this.radio = opts.radio ?? null;
    if (this.radio) this.repeat = 'off';
    this.queue = [...tracks];
    this.index = Math.max(0, Math.min(start, tracks.length - 1));
    this.unshuffled = null;
    this.shuffle = false;
    if (opts.shuffle) {
      this.index = Math.floor(Math.random() * tracks.length);
      this.setShuffle(true);
    }
    await this.load(0, true);
  }

  /** Add tracks right after the current one. */
  playNext(tracks: Track[]) {
    if (!this.current) return void this.playList(tracks);
    this.queue.splice(this.index + 1, 0, ...tracks);
    this.dropPreload();
    this.save();
    this.remote?.resync();
  }

  /** Add tracks at the end of the queue. */
  enqueue(tracks: Track[]) {
    if (!this.current) return void this.playList(tracks);
    this.queue.push(...tracks);
    this.save();
    this.remote?.resync();
  }

  removeAt(i: number) {
    if (i === this.index) {
      this.queue.splice(i, 1);
      if (!this.queue.length) return this.clear();
      this.index = Math.min(i, this.queue.length - 1);
      void this.load(0, this.playing);
    } else {
      this.queue.splice(i, 1);
      if (i < this.index) this.index--;
      this.dropPreload();
    }
    this.save();
    this.remote?.resync();
  }

  move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= this.queue.length || to >= this.queue.length) return;
    const cur = this.current;
    const [t] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, t);
    this.index = cur ? this.queue.indexOf(cur) : -1;
    this.dropPreload();
    this.save();
    this.remote?.resync();
  }

  /** Start a radio: the first songs now, more as you listen. */
  async startRadio(radio: Radio) {
    const first = await this.radioBatch(radio, [], 15);
    if (!first.length) throw new Error('Nothing to play for this radio.');
    await this.playList(first, 0, { radio });
  }

  /** A jam changed what comes after the current song: take that, without touching what plays. */
  replaceUpcoming(tracks: Track[]) {
    if (this.index < 0) return;
    this.queue = [...this.queue.slice(0, this.index + 1), ...tracks];
    this.dropPreload();
    this.save();
    this.remote?.resync();
  }

  /** A jam on a JPlayer: show its queue and song (the server plays it; nothing loads here). */
  mirror(tracks: Track[], index: number, position: number, playing: boolean) {
    const before = this.current?.id;
    this.queue = tracks;
    this.index = index;
    if (this.current && this.current.id !== before) {
      this.reported = false;
      this.setMetadata(this.current);
    }
    this.remoteState({ position, playing, buffering: false });
    this.setMediaState();
  }

  /** Keep the queue going with a radio (a jam that never runs dry), or stop that. */
  setRadio(radio: Radio | null) {
    this.radio = radio;
    if (radio) this.repeat = 'off';
    this.save();
  }

  stopRadio() {
    this.radio = null;
    this.save();
  }

  private refilling = false;
  private async radioBatch(radio: Radio, exclude: string[], size: number): Promise<Track[]> {
    const r = await api.post<{ tracks: Track[] }>('/mixes/radio', { rules: radio.rules, lib: libraries.current, exclude, size });
    return r.tracks;
  }

  /** Keep a radio's queue topped up. */
  private async refill() {
    const radio = this.radio;
    if (!radio || this.refilling || this.queue.length - this.index > 6) return;
    this.refilling = true;
    try {
      const more = await this.radioBatch(radio, this.queue.map((t) => t.id).slice(-500), 20);
      if (this.radio === radio && more.length) {
        this.queue.push(...more);
        // A radio can run for days: forget songs long past.
        if (this.index > 80) {
          const drop = this.index - 40;
          this.queue.splice(0, drop);
          this.index -= drop;
        }
        this.save();
      }
    } catch {
      /* try again at the next song */
    } finally {
      this.refilling = false;
    }
  }

  clear() {
    this.radio = null;
    if (this.remote) this.remote.pause();
    this.audio?.pause();
    this.audio?.removeAttribute('src');
    this.dropPreload();
    this.queue = [];
    this.index = -1;
    this.playing = false;
    this.position = 0;
    this.info = null;
    this.expanded = false;
    this.save();
  }

  async jump(i: number) {
    if (i < 0 || i >= this.queue.length) return;
    this.index = i;
    await this.load(0, true);
  }

  /* ---------- controls ---------- */

  toggle() {
    if (!this.current) return;
    if (this.playing) this.pause();
    else void this.play();
  }

  async play() {
    if (!this.current) return;
    if (this.remote) return this.remote.play();
    if (!this.audio?.src) return this.load(this.position, true);
    try {
      await this.audio.play();
      this.clearBlocked();
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'NotAllowedError') this.waitForTap();
      else if (name !== 'AbortError') this.error = `Couldn't start “${this.current?.title ?? 'this track'}”.`;
    }
  }

  private waitForTap() {
    this.playing = false;
    this.buffering = false;
    this.blocked = true;
    this.setMediaState();
    if (this.unblock) return;
    const go = () => {
      this.clearBlocked();
      // Called inside the tap: the browser allows it now.
      if (this.current && !this.remote) void this.play();
    };
    const opts = { capture: true, once: true } as const;
    const off = () => {
      document.removeEventListener('pointerup', go, opts);
      document.removeEventListener('keydown', go, opts);
    };
    document.addEventListener('pointerup', go, opts);
    document.addEventListener('keydown', go, opts);
    this.unblock = off;
  }

  private clearBlocked() {
    if (!this.blocked && !this.unblock) return;
    this.blocked = false;
    this.unblock?.();
    this.unblock = null;
  }

  pause() {
    this.clearBlocked();
    if (this.remote) return this.remote.pause();
    this.audio?.pause();
  }

  async nextTrack(auto = false) {
    if (!this.queue.length) return;
    if (!auto) this.onTakeover?.();
    if (auto && this.repeat === 'one') return this.load(0, true);
    if (this.index >= this.queue.length - 1 && this.radio) await this.refill();
    if (this.index < this.queue.length - 1) this.index++;
    else if (this.repeat === 'all') this.index = 0;
    else {
      this.pause();
      this.seek(0);
      return;
    }
    await this.load(0, true);
  }

  async prevTrack() {
    this.onTakeover?.();
    if (this.position > 3 || this.index === 0) return this.seek(0);
    this.index--;
    await this.load(0, true);
  }

  seek(seconds: number) {
    if (!this.current || (!this.audio && !this.remote)) return;
    const t = Math.max(0, Math.min(seconds, this.duration - 0.5));
    this.position = t;
    if (this.remote) {
      this.remote.seek(t);
      return;
    }
    const el = this.audio!;
    if (this.info?.mode === 'direct') {
      el.currentTime = t;
    } else {
      void this.load(t, this.playing || !el.paused);
    }
    this.updatePositionState();
  }

  skipBy(seconds: number) {
    this.seek(this.position + seconds);
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.muted = false;
    this.remote?.setVolume(this.volume);
    if (this.audio) {
      this.audio.volume = this.volume;
      this.audio.muted = false;
    }
    try {
      localStorage.setItem('roam.volume', String(this.volume));
    } catch {
      /* ignore */
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this.remote?.setMuted(this.muted);
    if (this.audio) this.audio.muted = this.muted;
  }

  setShuffle(on: boolean) {
    if (on === this.shuffle) return;
    this.shuffle = on;
    const cur = this.current;
    if (on) {
      this.unshuffled = this.queue.map((t) => t.id);
      const rest = this.queue.filter((_, i) => i !== this.index);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      this.queue = cur ? [cur, ...rest] : rest;
      this.index = cur ? 0 : -1;
    } else if (this.unshuffled) {
      const byId = new Map(this.queue.map((t) => [t.id, t]));
      const restored = this.unshuffled.map((id) => byId.get(id)).filter((t): t is Track => !!t);
      // Tracks added while shuffled go at the end.
      for (const t of this.queue) if (!this.unshuffled.includes(t.id)) restored.push(t);
      this.queue = restored;
      this.index = cur ? this.queue.findIndex((t) => t.id === cur.id) : -1;
      this.unshuffled = null;
    }
    this.dropPreload();
    this.save();
    this.remote?.resync();
  }

  cycleRepeat() {
    if (this.radio) return;
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    this.save();
  }

  /* ---------- loading a track ---------- */

  private quality(): Quality | '' {
    const prefs = session.prefs;
    const conn = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection;
    const mobile = conn?.type === 'cellular' || conn?.saveData;
    return (mobile && prefs?.mobileQuality) || prefs?.quality || '';
  }

  private element(): HTMLAudioElement {
    const el = new Audio();
    el.preload = 'auto';
    el.volume = this.volume;
    el.muted = this.muted;
    watchOutputs(el);
    return el;
  }

  private attach(el: HTMLAudioElement) {
    if (this.audio && this.audio !== el) {
      const old = this.audio;
      old.onplay = old.onpause = old.onwaiting = old.onplaying = old.oncanplay = old.ontimeupdate = old.onended = old.onerror = null;
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.audio = el;
    el.volume = this.volume;
    el.muted = this.muted;
    el.onplay = () => {
      this.playing = true;
      this.error = null;
      this.setMediaState();
    };
    el.onpause = () => {
      this.playing = false;
      this.setMediaState();
      this.save();
    };
    el.onwaiting = () => (this.buffering = true);
    el.onplaying = () => (this.buffering = false);
    el.oncanplay = () => (this.buffering = false);
    el.ontimeupdate = () => this.tick();
    el.onended = () => {
      this.endedSeen = el.currentSrc;
      if (this.sleep?.endOfTrack) {
        this.sleep = null;
        this.playing = false;
        return;
      }
      void this.nextTrack(true);
    };
    el.onerror = () => {
      if (!el.getAttribute('src')) return;
      this.buffering = false;
      this.playing = false;
      this.error = `Couldn't play “${this.current?.title ?? 'this track'}”.`;
    };
  }

  private async load(at: number, autoplay: boolean) {
    const track = this.current;
    if (!track) return;
    const seq = ++this.loadSeq;
    this.error = null;
    void this.refill();
    this.position = at;
    this.reported = at > 0 && this.reported;
    if (at === 0) this.reported = false;
    this.buffering = true;
    this.setMetadata(track);

    if (this.remote) {
      this.remote.loadFrom(this.index, at, autoplay);
      this.save();
      return;
    }

    // The preloaded next track: just switch to it.
    if (at === 0 && this.next?.id === track.id) {
      const { el, info } = this.next;
      this.next = null;
      this.info = info;
      this.offset = 0;
      this.attach(el);
      if (autoplay) await this.play();
      this.save();
      return;
    }
    this.dropPreload();

    let info: PlayInfo;
    try {
      info = await api.get<PlayInfo>(`/play/${encodeURIComponent(track.id)}${this.quality() ? `?q=${this.quality()}` : ''}`);
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.buffering = false;
      this.error = (e as Error).message;
      return;
    }
    if (seq !== this.loadSeq) return;
    this.info = info;
    // One <audio> for the whole session (iPhones only keep playing in the background, and
    // AirPlay only stays connected, when it's always the same element).
    const el = this.audio ?? this.element();
    if (el !== this.audio) this.attach(el);
    if (info.mode === 'direct') {
      this.offset = 0;
      el.src = info.url;
      if (at > 0) {
        const jumpTo = at;
        el.addEventListener('loadedmetadata', () => (el.currentTime = jumpTo), { once: true });
      }
    } else {
      this.offset = at;
      el.src = at > 0 ? `${info.url}&t=${at.toFixed(1)}` : info.url;
    }
    if (autoplay) await this.play();
    else this.buffering = false;
    this.save();
  }

  private dropPreload() {
    if (this.next) {
      this.next.el.removeAttribute('src');
      this.next.el.load();
      this.next = null;
    }
  }

  /** Called as the track plays. */
  private tick() {
    if (!this.audio || this.remote) return;
    this.position = this.offset + this.audio.currentTime;
    const remaining = this.duration - this.position;
    // Load the next track ~20 s before the end, so it starts without a gap. Not when the sound
    // goes elsewhere (AirPlay, Remote Playback) or on iPhones: those need the one element.
    const sticky = IOS || outputs.airplayActive || outputs.remoteActive;
    if (!sticky && session.prefs?.preload !== false && remaining < 20 && remaining > 0 && !this.next && this.repeat !== 'one') void this.preloadNext();
    this.progress();
  }

  /** Bookkeeping while playing, here or on a remote device. */
  private progress() {
    // Count the play after half the track or 4 minutes, like scrobblers do.
    if (!this.reported && this.current && this.position >= Math.min(this.duration / 2, 240)) {
      this.reported = true;
      void api.post('/plays', { trackId: this.current.id, albumId: this.current.albumId }).catch(() => {});
    }
    if (this.sleep?.until && Date.now() >= this.sleep.until) {
      this.sleep = null;
      this.pause();
    }
    if (Math.floor(this.position) % 10 === 0) this.updatePositionState();
    if (Math.floor(this.position) % 15 === 0) this.save();
  }

  /* ---------- sleep timer ---------- */

  setSleep(minutes: number | 'track' | null) {
    this.sleep = minutes === null ? null : minutes === 'track' ? { until: null, endOfTrack: true } : { until: Date.now() + minutes * 60_000, endOfTrack: false };
  }

  /* ---------- a remote device (Google Cast) ---------- */

  // Remote devices report every second or two; in between, the clock runs on here (smooth seek
  // bar and lyrics).
  private remoteBase = { pos: 0, at: 0 };
  private remoteClock: number | undefined;

  attachRemote(r: RemoteTarget, resumed: boolean) {
    const wasPlaying = this.playing;
    clearInterval(this.remoteClock);
    this.remoteClock = window.setInterval(() => {
      if (!this.remote || !this.playing || this.buffering || !this.remoteBase.at) return;
      const pos = this.remoteBase.pos + (performance.now() - this.remoteBase.at) / 1000;
      this.position = this.duration ? Math.min(pos, this.duration) : pos;
    }, 250);
    this.audio?.pause();
    this.dropPreload();
    this.remote = r;
    if (!resumed && this.current) r.loadFrom(this.index, this.position, wasPlaying || true);
  }

  /** The cast session ended: carry on here, paused where it was. */
  detachRemote() {
    clearInterval(this.remoteClock);
    this.remoteBase = { pos: 0, at: 0 };
    this.remote = null;
    this.playing = false;
    this.buffering = false;
    // Next "play" loads the track again at the position the remote reached.
    this.audio?.removeAttribute('src');
    this.info = null;
  }

  /** What the remote device reports. */
  remoteState(st: { position: number; playing: boolean; buffering: boolean }) {
    this.position = st.position;
    this.remoteBase = { pos: st.position, at: performance.now() };
    this.playing = st.playing;
    this.buffering = st.buffering;
    this.progress();
  }

  /** The remote device moved on to this track by itself. */
  remoteAt(trackId: string) {
    if (this.current?.id === trackId) return;
    const i = this.queue.findIndex((t, k) => k >= this.index && t.id === trackId);
    if (i < 0) return;
    if (this.sleep?.endOfTrack) {
      this.sleep = null;
      this.remote?.pause();
    }
    this.index = i;
    this.reported = false;
    if (this.current) this.setMetadata(this.current);
    void this.refill();
    this.save();
  }

  /** Which tracks come next (for the remote device's queue). */
  upcoming(from: number, n: number) {
    return this.queue.slice(from, from + n);
  }

  private preloading = false;
  private async preloadNext() {
    if (this.preloading) return;
    const i = this.index < this.queue.length - 1 ? this.index + 1 : this.repeat === 'all' ? 0 : -1;
    const t = i >= 0 ? this.queue[i] : null;
    if (!t || t.id === this.current?.id) return;
    this.preloading = true;
    try {
      const q = this.quality();
      const info = await api.get<PlayInfo>(`/play/${encodeURIComponent(t.id)}${q ? `?q=${q}` : ''}`);
      const el = this.element();
      el.src = info.url;
      el.load();
      this.next = { id: t.id, el, info };
    } catch {
      /* it'll load normally */
    } finally {
      this.preloading = false;
    }
  }

  /* ---------- lock screen, headphones, car ---------- */

  private setMetadata(t: Track) {
    if (!('mediaSession' in navigator)) return;
    const pic = (s: number) => art(t.thumb, s);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      album: t.album,
      artwork: t.thumb
        ? [
            { src: pic(256)!, sizes: '512x512', type: 'image/jpeg' },
            { src: pic(450)!, sizes: '900x900', type: 'image/jpeg' },
          ]
        : [],
    });
  }

  private setMediaState() {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = this.playing ? 'playing' : 'paused';
    this.updatePositionState();
  }

  private updatePositionState() {
    if (!('mediaSession' in navigator) || !this.duration) return;
    try {
      navigator.mediaSession.setPositionState({ duration: this.duration, position: Math.min(this.position, this.duration), playbackRate: 1 });
    } catch {
      /* not supported */
    }
  }

  /**
   * Make what Roam shows match what really plays. Phones pause or slow down pages in the
   * background (screen off, another app): events can arrive late or not at all. So when the app
   * comes back, and every few seconds, read the truth from the audio itself.
   */
  resync(woke = false) {
    if (this.remote) {
      if (woke) this.remote.wake?.();
      return;
    }
    // The preloaded next song is the one playing: switch over to it.
    if (this.next && !this.next.el.paused && this.next.el.currentTime > 0) {
      const i = this.queue.findIndex((t, k) => k > this.index && t.id === this.next!.id);
      if (i >= 0) {
        const { el, info } = this.next;
        this.next = null;
        this.index = i;
        this.info = info;
        this.offset = 0;
        this.attach(el);
        this.reported = false;
        if (this.current) this.setMetadata(this.current);
      }
    }
    const el = this.audio;
    if (!el || !el.getAttribute('src')) return;
    // A song that ended while nobody was looking.
    if (el.ended && this.current && this.endedSeen !== el.currentSrc) {
      el.onended?.(new Event('ended'));
      return;
    }
    const playing = !el.paused && !el.ended;
    if (playing !== this.playing) {
      this.playing = playing;
      this.setMediaState();
    }
    const pos = this.offset + el.currentTime;
    if (Number.isFinite(pos) && Math.abs(pos - this.position) > 0.5) this.position = pos;
  }

  private watching = false;
  private endedSeen = '';
  /** Resync when the app comes back to the front, and every few seconds. */
  watch() {
    if (this.watching || typeof document === 'undefined') return;
    this.watching = true;
    const woke = () => this.resync(true);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && woke());
    window.addEventListener('pageshow', woke);
    window.addEventListener('focus', woke);
    window.setInterval(() => this.resync(), 3000);
  }

  initMediaSession() {
    this.watch();
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* not supported */
      }
    };
    set('play', () => void this.play());
    set('pause', () => this.pause());
    set('nexttrack', () => void this.nextTrack());
    set('previoustrack', () => void this.prevTrack());
    set('seekto', (d) => d.seekTime !== undefined && this.seek(d.seekTime));
    set('seekbackward', (d) => this.skipBy(-(d.seekOffset ?? 10)));
    set('seekforward', (d) => this.skipBy(d.seekOffset ?? 10));
    set('stop', () => this.pause());
  }

  /* ---------- remembering the queue ---------- */

  private snapshot(): Saved {
    return {
      tracks: $state.snapshot(this.queue) as Track[],
      index: this.index,
      position: Math.floor(this.position),
      shuffle: this.shuffle,
      repeat: this.repeat,
      unshuffled: this.unshuffled,
      radio: $state.snapshot(this.radio) as Radio | null,
      savedAt: Date.now(),
    };
  }

  private save() {
    if (session.prefs?.rememberQueue === false) return;
    const snap = this.snapshot();
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(snap));
    } catch {
      /* full or private */
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void api.put('/queue', snap).catch(() => {}), 2000);
  }

  /** On start-up: the newest of this browser's queue and the one saved on the server. */
  async restore() {
    if (session.prefs?.rememberQueue === false || this.queue.length) return;
    let local: Saved | null = null;
    try {
      local = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null');
    } catch {
      /* ignore */
    }
    const remote = await api.get<{ queue: Saved | null }>('/queue').then((r) => r.queue).catch(() => null);
    const pick = [local, remote].filter((x): x is Saved => !!x?.tracks?.length).sort((a, b) => b.savedAt - a.savedAt)[0];
    if (!pick || this.queue.length) return;
    this.queue = pick.tracks;
    this.index = Math.min(Math.max(0, pick.index), pick.tracks.length - 1);
    this.position = pick.position || 0;
    this.shuffle = !!pick.shuffle;
    this.repeat = pick.repeat ?? 'off';
    this.unshuffled = pick.unshuffled ?? null;
    this.radio = pick.radio ?? null;
    if (this.current) this.setMetadata(this.current);
  }

  get audioElement() {
    return this.audio;
  }

  /** Logging out: stop and forget this browser's copy. */
  reset() {
    this.clear();
    try {
      localStorage.removeItem(LOCAL_KEY);
    } catch {
      /* ignore */
    }
  }
}

export const player = new Player();
