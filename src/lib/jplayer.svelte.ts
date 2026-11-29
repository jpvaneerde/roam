// Playing on a JPlayer (your Raspberry Pi players). Roam's server passes everything on; the
// JPlayer plays from Plex itself, so this device can sleep. Roam follows along by asking for its
// state every couple of seconds, keeps its queue topped up (radio too), and lets go when someone
// switches the player to something else (radio, CD, Spotify…).

import { api } from './server';
import { player, type RemoteTarget } from './player.svelte';
import { toast } from './toast.svelte';

export interface JPlayerInfo {
  id: string;
  name: string;
  room: string;
  online: boolean;
  source: string | null;
  playing: boolean;
  title: string | null;
  artist: string | null;
}

interface JState {
  source: string | null;
  state: string;
  key: string | null;
  position: number;
  duration: number;
  queueIndex: number | null;
  volume: number | null;
}

const SAVED = 'roam.jplayer';
const BATCH = 100;

class JPlayerRemote implements RemoteTarget {
  list = $state<JPlayerInfo[]>([]);
  error = $state<string | null>(null);
  active = $state<{ id: string; name: string } | null>(null);
  private sent: string[] = [];
  private poller: number | undefined;
  private strayPolls = 0;
  private busy = false;
  private appending = false;
  private resyncTimer: number | undefined;
  private volumeBeforeMute = 0.5;

  async refresh(fresh = false) {
    try {
      this.list = (await api.get<{ players: JPlayerInfo[] }>(`/jplayers${fresh ? '?fresh=1' : ''}`)).players;
      this.error = null;
    } catch (e) {
      this.error = (e as Error).message;
    }
  }

  private label(p: { name: string; room?: string }) {
    return p.room && p.room !== p.name ? `${p.name} (${p.room})` : p.name;
  }

  /** Start playing the queue on this JPlayer, from where it is. */
  async connect(p: JPlayerInfo) {
    if (this.active?.id === p.id) return;
    if (this.active) this.disconnect(false);
    this.active = { id: p.id, name: this.label(p) };
    try {
      localStorage.setItem(SAVED, JSON.stringify(this.active));
    } catch {
      /* ignore */
    }
    player.attachRemote(this, false);
    this.startPolling();
  }

  /** Back to this device. `pauseThere`: stop the JPlayer (Spotify-style handing over). */
  disconnect(pauseThere = true) {
    const a = this.active;
    if (!a) return;
    clearInterval(this.poller);
    if (pauseThere) void this.control('pause');
    this.active = null;
    this.sent = [];
    try {
      localStorage.removeItem(SAVED);
    } catch {
      /* ignore */
    }
    player.detachRemote();
  }

  /** After a reload: still playing our queue there? Then carry on following it. */
  async resume() {
    let saved: { id: string; name: string } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(SAVED) ?? 'null');
    } catch {
      /* ignore */
    }
    if (!saved || !player.current) return;
    const st = await api.get<JState>(`/jplayers/${encodeURIComponent(saved.id)}/state`).catch(() => null);
    if (!st || st.source !== 'plex' || !st.key || !player.queue.some((t) => t.id === st.key)) {
      localStorage.removeItem(SAVED);
      return;
    }
    this.active = saved;
    player.attachRemote(this, true);
    const i = player.queue.findIndex((t) => t.id === st.key);
    this.sent = player.upcoming(i, BATCH).map((t) => t.id);
    this.startPolling();
  }

  wake() {
    void this.poll();
  }

  private startPolling() {
    clearInterval(this.poller);
    this.strayPolls = 0;
    this.poller = window.setInterval(() => void this.poll(), 2000);
    void this.poll();
  }

  private async poll() {
    const a = this.active;
    if (!a || this.busy) return;
    let st: JState;
    try {
      st = await api.get<JState>(`/jplayers/${encodeURIComponent(a.id)}/state`);
    } catch {
      return; // a hiccup: try again
    }
    if (this.active !== a) return;
    // Someone else took the player (radio, CD, another app): let go after two checks.
    const ours = st.source === 'plex' && (!st.key || this.sent.includes(st.key) || player.queue.some((t) => t.id === st.key));
    if (!ours) {
      if (++this.strayPolls >= 2) {
        toast.show(`${a.name} is playing something else now. Back on this device.`);
        this.disconnect(false);
      }
      return;
    }
    this.strayPolls = 0;
    player.remoteState({ position: st.position, playing: st.state === 'playing' || st.state === 'loading', buffering: st.state === 'loading' });
    if (st.volume !== null) player.volume = st.volume / 100;
    if (st.key) {
      player.remoteAt(st.key);
      void this.topUp(st.key);
    }
  }

  private async control(action: string, value?: number) {
    const a = this.active;
    if (!a) return;
    try {
      await api.post(`/jplayers/${encodeURIComponent(a.id)}/control`, { action, value });
    } catch (e) {
      toast.show((e as Error).message, 'error');
    }
  }

  /** Near the end of what the JPlayer has: send the next songs. */
  private async topUp(currentKey: string) {
    if (this.appending || !this.active) return;
    const at = this.sent.lastIndexOf(currentKey);
    if (at < 0 || this.sent.length - at > 5) return;
    const lastIndex = player.queue.findIndex((t, i) => i >= player.index && t.id === this.sent.at(-1));
    const more = lastIndex >= 0 ? player.upcoming(lastIndex + 1, BATCH).map((t) => t.id) : [];
    if (!more.length) return;
    this.appending = true;
    try {
      await api.post(`/jplayers/${encodeURIComponent(this.active.id)}/append`, { trackIds: more });
      this.sent.push(...more);
    } catch {
      /* next poll tries again */
    } finally {
      this.appending = false;
    }
  }

  /* ---------- RemoteTarget ---------- */

  async loadFrom(index: number, at: number, autoplay: boolean) {
    const a = this.active;
    if (!a) return;
    const ids = player.upcoming(index, BATCH).map((t) => t.id);
    if (!ids.length) return;
    // Already on the player (next, previous, a song further on): just jump there.
    const pos = this.sent.indexOf(ids[0]);
    if (pos >= 0 && ids.slice(0, this.sent.length - pos).join() === this.sent.slice(pos, pos + ids.length).join()) {
      await this.control('jump', pos);
      if (at > 2) setTimeout(() => void this.control('seek', at), 800);
      if (!autoplay) setTimeout(() => void this.control('pause'), 300);
      return;
    }
    this.busy = true;
    try {
      await api.post(`/jplayers/${encodeURIComponent(a.id)}/play`, { trackIds: ids, index: 0 });
      this.sent = ids;
      if (at > 2) {
        await new Promise((r) => setTimeout(r, 800)); // let it start before jumping
        await this.control('seek', at);
      }
      if (!autoplay) await this.control('pause');
    } catch (e) {
      toast.show((e as Error).message, 'error');
      this.disconnect(false);
    } finally {
      this.busy = false;
    }
  }

  play() {
    void this.control('play');
  }

  pause() {
    void this.control('pause');
  }

  seek(t: number) {
    void this.control('seek', t);
  }

  setVolume(v: number) {
    void this.control('volume', Math.round(v * 100));
  }

  setMuted(m: boolean) {
    if (m) this.volumeBeforeMute = player.volume || 0.5;
    void this.control('volume', m ? 0 : Math.round(this.volumeBeforeMute * 100));
  }

  resync() {
    clearTimeout(this.resyncTimer);
    this.resyncTimer = window.setTimeout(() => {
      if (!this.active || !player.current) return;
      const want = player.upcoming(player.index, BATCH).map((t) => t.id);
      const from = this.sent.indexOf(player.current.id);
      const have = from >= 0 ? this.sent.slice(from, from + want.length) : [];
      if (want.join() !== have.join()) void this.loadFrom(player.index, player.position, player.playing);
    }, 500);
  }
}

export const jplayers = new JPlayerRemote();
