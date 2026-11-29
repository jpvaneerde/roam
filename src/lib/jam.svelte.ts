// Jams in the app. The host's app plays the jam (here, on a JPlayer or a Chromecast) and is in
// charge of the queue: it applies what members ask for and reports the queue back. Members see it
// through the live channel and send wishes.

import { api, DEFAULT_RULES, type Track } from './server';
import { live, outputLabel } from './live.svelte';
import { player } from './player.svelte';
import { session } from './session.svelte';
import { toast } from './toast.svelte';

export interface JamOptions {
  name: string;
  visibility: 'home' | 'everyone';
  membersCanSkip: boolean;
  radio: boolean;
}

class JamHost {
  /** The jam this device hosts. */
  hosting = $state<string | null>(null);
  private stopEffects: (() => void) | null = null;
  private timer: number | undefined;
  private pushTimer: number | undefined;

  constructor() {
    live.on('jam-command', (c) => void this.apply(c));
    live.on('jam-ended', (d) => {
      toast.show(`${d.by} ended the jam “${d.name}”.`);
      live.stopFollow(false);
    });
    // After a reload: still the host on this device? Carry on.
    live.on('state', () => {
      const j = live.myJam;
      if (j?.role === 'host' && j.hostDevice === live.device && this.hosting !== j.id) this.host(j.id);
      if (this.hosting && (!j || j.id !== this.hosting || j.role !== 'host')) this.unhost();
    });
  }

  private snapshot() {
    return {
      queue: $state.snapshot(player.queue).slice(Math.max(0, player.index - 20), player.index + 300),
      index: Math.min(player.index, 20),
      position: player.position,
      playing: player.playing,
      output: outputLabel(),
    };
  }

  async start(o: JamOptions) {
    const { id } = await api.post<{ id: string }>('/live/jams', { deviceId: live.device, name: o.name, visibility: o.visibility, membersCanSkip: o.membersCanSkip, state: this.snapshot() });
    if (o.radio) {
      const seed = player.current;
      player.setRadio({
        label: o.name || 'Jam',
        rules: seed ? { ...DEFAULT_RULES, start: 'track', trackId: seed.id, perArtist: 2 } : { ...DEFAULT_RULES, start: 'surprise', perArtist: 2 },
      });
    }
    this.host(id);
    return id;
  }

  private host(id: string) {
    this.unhost();
    this.hosting = id;
    // Report the queue whenever it changes, and the position every 10 s.
    this.stopEffects = $effect.root(() => {
      $effect(() => {
        void player.queue.length;
        void player.index;
        void player.current?.id;
        void player.playing;
        void outputLabel();
        this.push();
      });
    });
    this.timer = window.setInterval(() => this.push(true), 10_000);
  }

  private unhost() {
    this.stopEffects?.();
    this.stopEffects = null;
    clearInterval(this.timer);
    this.hosting = null;
  }

  private push(now = false) {
    const id = this.hosting;
    if (!id) return;
    clearTimeout(this.pushTimer);
    this.pushTimer = window.setTimeout(() => void api.put(`/live/jams/${id}/state`, { deviceId: live.device, state: this.snapshot() }).catch(() => {}), now ? 0 : 400);
  }

  /** A member's wish (or our own from another of our devices). */
  private async apply(c: Record<string, unknown>) {
    if (!this.hosting || c.jam !== this.hosting) return;
    const by = (c.by as { name: string })?.name ?? 'Someone';
    const mine = (c.by as { id: string })?.id === session.user?.id;
    switch (c.type) {
      case 'add': {
        const tracks = c.tracks as Track[];
        if (!player.current) await player.playList(tracks, 0, { radio: player.radio ?? undefined, follow: true });
        else if (c.where === 'next') player.playNext(tracks);
        else player.enqueue(tracks);
        if (!mine) toast.show(`${by} added “${tracks[0].title}”${tracks.length > 1 ? ` and ${tracks.length - 1} more` : ''}`);
        break;
      }
      case 'skip':
        await player.nextTrack(true);
        if (!mine) toast.show(`${by} skipped a song`);
        break;
      case 'remove': {
        // The index is in the reported window (which starts up to 20 before the current song).
        const offset = Math.max(0, player.index - 20);
        const i = offset + Number(c.index);
        if (player.queue[i]?.id === c.trackId) player.removeAt(i);
        break;
      }
      case 'play':
        await player.play();
        break;
      case 'pause':
        player.pause();
        break;
    }
    this.push(true);
  }

  async end() {
    const id = this.hosting ?? live.myJam?.id;
    if (!id) return;
    await api.del(`/live/jams/${id}`);
    player.setRadio(null);
    this.unhost();
  }
}

export const jam = new JamHost();

/* ---------- as a member ---------- */

export async function joinJam(id: string) {
  await api.post(`/live/jams/${id}/join`);
}

export async function leaveJam(id: string) {
  live.stopFollow(false);
  await api.post(`/live/jams/${id}/leave`);
}

export async function jamCommand(id: string, cmd: Record<string, unknown>) {
  try {
    await api.post(`/live/jams/${id}/command`, cmd);
    return true;
  } catch (e) {
    toast.show((e as Error).message, 'error');
    return false;
  }
}

/** Add songs to the jam I'm in (host or member). */
export async function addToJam(tracks: Track[], where: 'next' | 'end' = 'end') {
  const j = live.myJam;
  if (!j || !tracks.length) return;
  const ok = await jamCommand(j.id, { type: 'add', tracks: tracks.map((t) => $state.snapshot(t)), where });
  if (ok) toast.show(`Added “${tracks[0].title}”${tracks.length > 1 ? ` and ${tracks.length - 1} more` : ''} to ${j.name}`);
}
