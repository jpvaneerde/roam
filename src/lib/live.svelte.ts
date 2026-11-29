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
  hostOnline: boolean;
  state: { queue: Track[]; index: number; position: number; playing: boolean; output: string; at: number; age: number };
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
  /** Listening along with someone. */
  follow = $state<{ id: string; name: string } | null>(null);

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
      void this.report(true);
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
    for (const ev of ['jam-command', 'jam-ended']) {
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
    this.timer = window.setInterval(() => void this.report(true), 15_000);
    player.onTakeover = () => this.stopFollow(false);
  }

  stop() {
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

  async startFollow(p: LivePerson) {
    if (!p.track) return;
    this.follow = { id: p.id, name: p.name };
    if (player.remote) {
      // Listening along happens on this device.
      jplayers.active && jplayers.disconnect(false);
      cast.active && cast.stop();
    }
    await player.playList([p.track], 0, { follow: true });
    player.seek(this.positionOf(p));
    this.heldByThem = !p.playing;
    if (!p.playing) player.pause();
    toast.show(`Listening along with ${p.name}`);
  }

  stopFollow(say = true) {
    if (!this.follow) return;
    const name = this.follow.name;
    this.follow = null;
    if (say) toast.show(`Stopped listening along with ${name}`);
  }

  /** Keep up with the person we listen along with. */
  private followUpdate() {
    const f = this.follow;
    if (!f) return;
    const p = this.people.find((x) => x.id === f.id);
    if (!p || !p.track) {
      this.follow = null;
      toast.show(`${f.name} stopped playing.`);
      return;
    }
    const at = this.positionOf(p);
    if (player.current?.id !== p.track.id) {
      const t = p.track;
      void player.playList([t], 0, { follow: true }).then(() => {
        player.seek(at);
        this.heldByThem = !p.playing;
        if (!p.playing) player.pause();
      });
      return;
    }
    // Follow their pause and play; a pause of your own stays yours.
    if (!p.playing && player.playing) {
      player.pause();
      this.heldByThem = true;
    } else if (p.playing && !player.playing && this.heldByThem) {
      this.heldByThem = false;
      void player.play();
    }
    if (player.playing && Math.abs(player.position - at) > 3) player.seek(at);
  }
}

export const live = new Live();
