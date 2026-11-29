// Listening together, in the app: the live channel, what this app reports, and "listen along".

import { api, type Track } from './server';
import { player } from './player.svelte';
import { session } from './session.svelte';
import { toast } from './toast.svelte';
import { cast } from './cast.svelte';
import { jplayers } from './jplayer.svelte';
import { outputs } from './outputs.svelte';

export interface LivePerson {
  id: string;
  name: string;
  track: Track | null;
  position: number;
  playing: boolean;
  output: string;
  home: boolean;
  age: number;
  jam: { id: string; name: string } | null;
}

export interface JamView {
  id: string;
  name: string;
  host: { id: string; name: string };
  visibility: 'home' | 'everyone';
  membersCanSkip: boolean;
  members: { id: string; name: string }[];
  role: 'host' | 'member' | 'none';
  hostDevice: string;
  /** It plays on (a JPlayer, or the host's app is there). */
  hostOnline: boolean;
  output: { kind: 'app' | 'jplayer'; id?: string; name: string };
  radio: boolean;
  problem: string | null;
  /** The host's app is quiet: the song shown is worked out from the songs' lengths. */
  estimated: boolean;
  state: { queue: Track[]; offset: number; index: number; playing: boolean; pos: number; posAt: number; rev: number; jumpRev: number; ctlRev: number };
}

/** Server time minus ours (the jam's clock is the server's). */
let skew = 0;

/** Where the jam's song is now (seconds). */
export function jamPosition(j: JamView, t = Date.now()) {
  const s = j.state;
  const cur = s.queue[s.index];
  const p = s.playing ? s.pos + (t + skew - s.posAt) / 1000 : s.pos;
  return Math.max(0, cur?.duration ? Math.min(p, cur.duration / 1000) : p);
}

type Handler = (data: Record<string, unknown>) => void;

function deviceId() {
  try {
    let id = localStorage.getItem('roam.device');
    if (!id) {
      id = `d-${crypto.randomUUID()}`;
      localStorage.setItem('roam.device', id);
    }
    return id;
  } catch {
    return `d-${Math.random().toString(36).slice(2, 12)}`;
  }
}

/** Where this app's sound goes, for others to see ("on Lounge"). */
export function outputLabel() {
  return jplayers.active?.name ?? (cast.active ? cast.device : outputs.airplayActive ? 'AirPlay' : '');
}

class Live {
  readonly device = deviceId();
  connected = $state(false);
  home = $state(false);
  people = $state<LivePerson[]>([]);
  jams = $state<JamView[]>([]);
  /** When the last state arrived (to age positions). */
  receivedAt = $state(0);
  /** Listening along with someone, or hearing a jam here. */
  follow = $state<{ kind: 'person' | 'jam'; id: string; name: string } | null>(null);

  myJam = $derived(this.jams.find((j) => j.role !== 'none') ?? null);

  private es: EventSource | null = null;
  private handlers = new Map<string, Handler[]>();
  private stopEffects: (() => void) | null = null;
  private timer: number | undefined;
  private lastSent = '';
  private heldByThem = false;

  on(event: string, fn: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn]);
  }

  private emit(event: string, data: Record<string, unknown>) {
    for (const fn of this.handlers.get(event) ?? []) fn(data);
  }

  start() {
    if (this.es || session.site?.social?.enabled === false) return;
    const es = new EventSource(`/api/live?device=${encodeURIComponent(this.device)}`);
    this.es = es;
    es.onopen = () => (this.connected = true);
    es.onerror = () => (this.connected = false); // EventSource reconnects by itself
    es.addEventListener('hello', (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      this.home = !!d.home;
      if (typeof d.serverTime === 'number') skew = d.serverTime - Date.now();
      void this.report(true);
      this.emit('hello', d);
    });
    es.addEventListener('state', (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { home: boolean; people: LivePerson[]; jams: JamView[] };
      this.home = d.home;
      this.people = d.people;
      this.jams = d.jams;
      this.receivedAt = Date.now();
      this.followUpdate();
      this.emit('state', d as unknown as Record<string, unknown>);
    });
    for (const ev of ['jam-note', 'jam-ended']) {
      es.addEventListener(ev, (e) => this.emit(ev, JSON.parse((e as MessageEvent).data)));
    }

    // Report what plays here: right away on changes, and every 15 s while something plays.
    this.stopEffects = $effect.root(() => {
      $effect(() => {
        void player.current?.id;
        void player.playing;
        void outputLabel();
        void this.report();
      });
    });
    this.timer = window.setInterval(() => void this.report(!!player.current), 15_000);
    // Back from the background: reconnect if the phone dropped the connection, and tell the
    // others what really plays now.
    if (this.onWake) {
      document.removeEventListener('visibilitychange', this.onWake);
      window.removeEventListener('pageshow', this.onWake);
    }
    this.onWake = () => {
      if (document.visibilityState !== 'visible' || !this.es) return;
      if (this.es.readyState === EventSource.CLOSED) {
        this.es = null;
        this.stopEffects?.();
        clearInterval(this.timer);
        this.start();
        return;
      }
      setTimeout(() => {
        void this.report(true);
        this.emit('wake', {});
      }, 300); // after the player's own resync
    };
    document.addEventListener('visibilitychange', this.onWake);
    window.addEventListener('pageshow', this.onWake);
    player.onTakeover = () => this.stopFollow(false);
  }

  private onWake: (() => void) | null = null;

  stop() {
    if (this.onWake) {
      document.removeEventListener('visibilitychange', this.onWake);
      window.removeEventListener('pageshow', this.onWake);
      this.onWake = null;
    }
    this.es?.close();
    this.es = null;
    this.connected = false;
    this.stopEffects?.();
    clearInterval(this.timer);
    this.people = [];
    this.jams = [];
    this.follow = null;
  }

  private async report(force = false) {
    if (!this.es) return;
    const t = player.current;
    const body = {
      deviceId: this.device,
      track: t ? $state.snapshot(t) : null,
      position: player.position,
      playing: player.playing,
      output: outputLabel(),
    };
    const key = JSON.stringify({ ...body, position: 0 });
    if (!force && key === this.lastSent) return;
    this.lastSent = key;
    await api.post('/live/presence', body).catch(() => {});
  }

  /** Someone's position right now, from the last report. */
  positionOf(p: { position: number; playing: boolean; age: number }) {
    return p.position + (p.playing ? (p.age + (Date.now() - this.receivedAt)) / 1000 : 0);
  }

  /* ---------- listen along ---------- */

  /** What the one we follow plays now. */
  private target(): { track: Track; position: number; playing: boolean } | null {
    const f = this.follow;
    if (!f) return null;
    if (f.kind === 'jam') {
      const j = this.jams.find((x) => x.id === f.id);
      const t = j?.state.queue[j.state.index];
      return j && t ? { track: t, position: jamPosition(j), playing: j.state.playing } : null;
    }
    const p = this.people.find((x) => x.id === f.id);
    return p?.track ? { track: p.track, position: this.positionOf(p), playing: p.playing } : null;
  }

  async startFollow(p: LivePerson) {
    if (!p.track) return;
    await this.begin({ kind: 'person', id: p.id, name: p.name });
  }

  /** Hear a jam on this device too, in step. */
  async followJam(j: JamView) {
    await this.begin({ kind: 'jam', id: j.id, name: j.name });
  }

  private async begin(f: { kind: 'person' | 'jam'; id: string; name: string }) {
    this.follow = f;
    if (player.remote) {
      // Listening along happens on this device.
      if (jplayers.active) jplayers.disconnect(false);
      if (cast.active) cast.stop();
    }
    const t = this.target();
    if (!t) return;
    this.heldByThem = !t.playing;
    await player.playList([t.track], 0, { follow: true });
    player.seek(this.target()?.position ?? t.position);
    if (!t.playing) player.pause();
    toast.show(f.kind === 'jam' ? `Hearing ${f.name} here` : `Listening along with ${f.name}`);
  }

  stopFollow(say = true) {
    if (!this.follow) return;
    const f = this.follow;
    this.follow = null;
    if (say) toast.show(f.kind === 'jam' ? `Stopped hearing ${f.name} here` : `Stopped listening along with ${f.name}`);
  }

  /** Keep up with the one we follow. */
  private followUpdate() {
    const f = this.follow;
    if (!f) return;
    const t = this.target();
    if (!t) {
      this.follow = null;
      toast.show(f.kind === 'jam' ? `${f.name} has ended.` : `${f.name} stopped playing.`);
      return;
    }
    if (this.switching) return;
    if (player.current?.id !== t.track.id) {
      const track = t.track;
      this.switching = true;
      void player.playList([track], 0, { follow: true }).finally(() => (this.switching = false)).then(() => {
        const now = this.target();
        if (now && now.track.id === track.id && now.position > 1) player.seek(now.position);
        this.heldByThem = !t.playing;
        if (!t.playing) player.pause();
      });
      return;
    }
    // Follow their pause and play; a pause of your own stays yours.
    if (!t.playing && player.playing) {
      player.pause();
      this.heldByThem = true;
    } else if (t.playing && !player.playing && this.heldByThem) {
      this.heldByThem = false;
      void player.play();
    }
    // Catch up when more than 3 s apart; not while loading (each seek of a converted stream starts
    // it again), and at most every 10 s.
    if (player.playing && !player.buffering && Math.abs(player.position - t.position) > 3 && Date.now() - this.lastSeek > 10_000) {
      this.lastSeek = Date.now();
      player.seek(t.position);
    }
  }

  private switching = false;
  private lastSeek = 0;

  /** While following: check the drift every few seconds too (reports don't come every second). */
  private driftTimer = typeof window !== 'undefined' ? window.setInterval(() => this.follow && this.followUpdate(), 4000) : 0;
}

export const live = new Live();
