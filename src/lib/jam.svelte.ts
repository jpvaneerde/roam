// Jams in the app. The server runs the jam (queue, clock, radio, JPlayer); the app shows it, sends
// what people ask for, and — on the host's device, when the jam plays here or on a Chromecast —
// plays it: it follows the server's queue and reports what really plays.

import { api, type Track } from './server';
import { live, outputLabel, jamPosition, type JamView } from './live.svelte';
import { player, type RemoteTarget } from './player.svelte';
import { libraries } from './library.svelte';
import { toast } from './toast.svelte';
import { DEFAULT_RULES } from './server';

export interface JamOptions {
  name: string;
  visibility: 'home' | 'everyone';
  membersCanSkip: boolean;
  radio: boolean;
}

const ids = (ts: { id: string }[]) => ts.map((t) => t.id).join(',');

export async function jamCommand(id: string, cmd: Record<string, unknown>) {
  try {
    await api.post(`/live/jams/${id}/command`, cmd);
    return true;
  } catch (e) {
    toast.show((e as Error).message, 'error');
    return false;
  }
}

/** The jam on a JPlayer, as the player's "remote": the buttons send commands to the server. */
class JamRemote implements RemoteTarget {
  private host: JamHost;
  constructor(host: JamHost) {
    this.host = host;
  }
  private get j() {
    return this.host.jam;
  }
  loadFrom(index: number, at: number) {
    const j = this.j;
    const t = player.queue[index];
    if (!j || !t) return;
    void jamCommand(j.id, { type: 'jump', index: j.state.offset + index, trackId: t.id, position: at });
  }
  play() {
    if (this.j) void jamCommand(this.j.id, { type: 'play' });
  }
  pause() {
    if (this.j) void jamCommand(this.j.id, { type: 'pause' });
  }
  seek(s: number) {
    if (this.j) void jamCommand(this.j.id, { type: 'seek', position: s });
  }
  setVolume(v: number) {
    const o = this.j?.output;
    if (o?.kind === 'jplayer' && o.id) void api.post(`/jplayers/${encodeURIComponent(o.id)}/control`, { action: 'volume', value: Math.round(v * 100) }).catch(() => {});
  }
  setMuted() {
    /* the JPlayer has its own volume */
  }
  /** The host changed the queue in Now Playing: the jam takes it. */
  resync() {
    this.host.sendQueue();
  }
}

class JamHost {
  /** The jam this app hosts (shown or played here). */
  jam = $state<JamView | null>(null);
  /** This device plays the jam (itself, or casting): it follows the server's queue. */
  playsHere = $derived(!!this.jam && this.jam.output.kind === 'app' && this.jam.hostDevice === live.device);
  /** This device is the remote for the jam on a JPlayer. */
  remoteHere = $derived(!!this.jam && this.jam.output.kind === 'jplayer' && this.jam.hostDevice === live.device);

  private seen = { rev: 0, jumpRev: 0, ctlRev: 0, id: '' };
  /** What the app's queue looked like after we last followed the server (to see the host's own changes). */
  private mirrored = '';
  private remote = new JamRemote(this);
  private reportTimer: number | undefined;
  private stopEffects: (() => void) | null = null;
  private applying = false;
  private startedHere = '';

  constructor() {
    live.on('state', () => this.onState());
    live.on('jam-ended', (d) => toast.show(`${d.by} ended the jam “${d.name}”.`));
    live.on('jam-note', (d) => toast.show(String(d.text)));
    live.on('hello', () => this.report());
    player.jamTakes = (tracks) => {
      const j = this.jam;
      if (!j) return false;
      void jamCommand(j.id, { type: 'add', where: 'now', tracks: tracks.map((t) => $state.snapshot(t)) }).then(
        (ok) => ok && toast.show(`Playing in ${j.name}: “${tracks[0].title}”${tracks.length > 1 ? ` and ${tracks.length - 1} more` : ''}`),
      );
      return true;
    };
    live.on('wake', () => this.report());
  }

  /* ---------- following the server ---------- */

  private onState() {
    const j = live.myJam?.role === 'host' ? live.myJam : null;
    const was = this.jam;
    this.jam = j;
    if (!j) {
      if (was) this.stop();
      return;
    }
    if (this.seen.id !== j.id) {
      // Just started here: this device already plays it. Opened again (reload, back later): play
      // what the jam plays now. Old play/pause/seek wishes don't count either way.
      const fresh = this.startedHere === j.id;
      this.seen = { rev: 0, jumpRev: fresh ? j.state.jumpRev : 0, ctlRev: j.state.ctlRev, id: j.id };
      this.start();
    }
    if (this.remoteHere) this.followRemote(j);
    else {
      if (player.remote === this.remote) player.detachRemote();
      if (this.playsHere) void this.followHere(j);
    }
    this.seen.rev = j.state.rev;
    this.seen.jumpRev = j.state.jumpRev;
    this.seen.ctlRev = j.state.ctlRev;
  }

  /** The jam plays on this device (or its Chromecast): play what the server says. */
  private async followHere(j: JamView) {
    const s = j.state;
    const cur = s.queue[s.index];
    if (player.radio) player.setRadio(null); // the server's radio fills the jam
    this.applying = true;
    try {
      if (!cur) return;
      // Back after a reload: same song, but the jam plays on and this player stands still.
      if (this.seen.jumpRev === 0 && player.current?.id === cur.id && s.playing && !player.playing) {
        const at = jamPosition(j);
        if (Math.abs(player.position - at) > 2) player.seek(at);
        await player.play();
        this.mirrored = this.queueKey();
        return;
      }
      // Someone skipped or jumped (or this device just took over): play that song.
      if (s.jumpRev !== this.seen.jumpRev && player.current?.id !== cur.id) {
        await player.playList(s.queue, s.index, { follow: true });
        const at = jamPosition(j);
        if (at > 1) player.seek(at);
        if (!s.playing) player.pause();
        this.mirrored = this.queueKey();
        this.report();
        return;
      }
      // The queue changed (added, removed, radio): take what comes after the current song.
      if (s.rev !== this.seen.rev || this.queueKey() !== this.mirrored) {
        const k = s.queue.findIndex((t) => t.id === player.current?.id);
        if (k >= 0) {
          const up = s.queue.slice(k + 1);
          if (ids(up) !== ids(player.queue.slice(player.index + 1))) player.replaceUpcoming(up);
        } else if (player.current) {
          // What plays here isn't in the jam any more (the host played something else): the jam
          // takes the host's queue.
          this.sendQueue();
        }
        this.mirrored = this.queueKey();
      }
      // Play, pause, seek from someone else.
      if (s.ctlRev !== this.seen.ctlRev && player.current?.id === cur.id) {
        const at = jamPosition(j);
        if (Math.abs(player.position - at) > 2) player.seek(at);
        if (s.playing && !player.playing) void player.play();
        if (!s.playing && player.playing) player.pause();
      }
    } finally {
      this.applying = false;
    }
  }

  /** The jam plays on a JPlayer: this device shows it and is its remote. */
  private followRemote(j: JamView) {
    if (player.remote !== this.remote) {
      if (player.remote) player.detachRemote();
      player.attachRemote(this.remote, true);
    }
    this.applying = true;
    player.mirror(j.state.queue, j.state.index, jamPosition(j), j.state.playing);
    this.mirrored = this.queueKey();
    this.applying = false;
  }

  private queueKey() {
    return ids(player.queue.slice(Math.max(0, player.index)));
  }

  /* ---------- the host's own changes and reports ---------- */

  private start() {
    this.stopEffects?.();
    this.stopEffects = $effect.root(() => {
      // Report what plays: at once when the song or play/pause changes.
      $effect(() => {
        void player.current?.id;
        void player.playing;
        void outputLabel();
        if (this.playsHere) this.report();
      });
      // The host changed their own queue (Now Playing, "Add to queue", played an album): the jam takes it.
      $effect(() => {
        void player.queue.length;
        void player.index;
        const key = this.queueKey();
        if (this.applying || !this.playsHere || !this.jam || key === this.mirrored) return;
        // Moving on to the next song by itself isn't a change.
        const mirroredIds = this.mirrored.split(',');
        const cur = player.current?.id;
        const k = cur ? mirroredIds.indexOf(cur) : -1;
        if (k >= 0 && mirroredIds.slice(k).join(',') === key) {
          this.mirrored = key;
          return;
        }
        this.sendQueue();
      });
    });
    clearInterval(this.reportTimer);
    this.reportTimer = window.setInterval(() => this.report(), 5000);
  }

  private stop() {
    this.stopEffects?.();
    this.stopEffects = null;
    clearInterval(this.reportTimer);
    if (player.remote === this.remote) player.detachRemote();
    this.seen = { rev: 0, jumpRev: 0, ctlRev: 0, id: '' };
  }

  private reporting = false;
  report() {
    const j = this.jam;
    // Waiting for a tap to start the sound: don't pause the jam for everyone meanwhile.
    if (!j || !this.playsHere || this.reporting || player.blocked) return;
    this.reporting = true;
    void api
      .post(`/live/jams/${j.id}/report`, { deviceId: live.device, trackId: player.current?.id, position: player.position, playing: player.playing, label: outputLabel() })
      .catch(() => {})
      .finally(() => (this.reporting = false));
  }

  /** The jam takes this app's queue (the host is in charge of their own queue). */
  sendQueue() {
    const j = this.jam;
    if (!j) return;
    const from = Math.max(0, player.index - 10);
    const queue = $state.snapshot(player.queue).slice(from, from + 500);
    this.mirrored = this.queueKey();
    void jamCommand(j.id, { type: 'replace', queue, index: player.index - from, position: player.position, playing: player.playing });
  }

  /* ---------- starting, ending, where it plays ---------- */

  async begin(o: JamOptions) {
    const from = Math.max(0, player.index - 10);
    const seed = player.current;
    const { id } = await api.post<{ id: string }>('/live/jams', {
      deviceId: live.device,
      name: o.name,
      visibility: o.visibility,
      membersCanSkip: o.membersCanSkip,
      radio: o.radio ? (seed ? { ...DEFAULT_RULES, start: 'track', trackId: seed.id, perArtist: 2 } : { ...DEFAULT_RULES, start: 'surprise', perArtist: 2 }) : null,
      lib: libraries.current,
      queue: $state.snapshot(player.queue).slice(from, from + 500),
      index: player.index - from,
      position: player.position,
      playing: player.playing,
      label: outputLabel(),
    });
    player.setRadio(null);
    this.startedHere = id;
    this.mirrored = this.queueKey();
    return id;
  }

  async end() {
    const id = this.jam?.id ?? live.myJam?.id;
    if (!id) return;
    const onJPlayer = this.remoteHere;
    await api.del(`/live/jams/${id}`);
    this.jam = null;
    this.stop();
    if (onJPlayer) player.pause();
  }

  /** Play the jam on a JPlayer (the server drives it from then on). */
  async toJPlayer(id: string) {
    const j = this.jam;
    if (!j) return;
    if (this.playsHere) {
      // Let the server know exactly where we are first.
      this.report();
      player.pause();
    }
    await jamCommand(j.id, { type: 'output', kind: 'jplayer', id, deviceId: live.device });
  }

  /** Play the jam here again (or on a Chromecast from here). */
  async toHere() {
    const j = this.jam;
    if (!j) return;
    if (player.remote === this.remote) player.detachRemote();
    await jamCommand(j.id, { type: 'output', kind: 'app', deviceId: live.device, label: outputLabel() });
  }
}

export const jam = new JamHost();

/* ---------- as a member ---------- */

export async function joinJam(id: string) {
  await api.post(`/live/jams/${id}/join`);
}

export async function leaveJam(id: string) {
  if (live.follow?.kind === 'jam') live.stopFollow(false);
  await api.post(`/live/jams/${id}/leave`);
}

/** Add songs to the jam I'm in (host or member). */
export async function addToJam(tracks: Track[], where: 'next' | 'end' = 'end') {
  const j = live.myJam;
  if (!j || !tracks.length) return;
  const ok = await jamCommand(j.id, { type: 'add', tracks: tracks.map((t) => $state.snapshot(t)), where });
  if (ok) toast.show(`${where === 'next' ? 'Plays next' : 'Added'}: “${tracks[0].title}”${tracks.length > 1 ? ` and ${tracks.length - 1} more` : ''}`);
}
