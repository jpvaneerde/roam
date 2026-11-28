// Lyrics for the track that's playing (fetched once per track, kept for the session).

import { api, type Lyrics } from './server';
import { player } from './player.svelte';

class LyricsStore {
  private cache = new Map<string, Lyrics | null>();
  current = $state<Lyrics | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);
  private forId: string | null = null;

  /** Fetch for the current track (call from an effect). */
  async load(id: string | null) {
    if (id === this.forId) return;
    this.forId = id;
    this.error = null;
    if (!id) {
      this.current = null;
      return;
    }
    if (this.cache.has(id)) {
      this.current = this.cache.get(id)!;
      return;
    }
    this.loading = true;
    this.current = null;
    try {
      const r = await api.get<{ lyrics: Lyrics | null }>(`/lyrics/${encodeURIComponent(id)}`);
      this.cache.set(id, r.lyrics);
      if (this.forId === id) this.current = r.lyrics;
    } catch (e) {
      if (this.forId === id) this.error = (e as Error).message;
    } finally {
      if (this.forId === id) this.loading = false;
    }
  }

  /** Index of the line being sung now (synced lyrics), or -1. */
  active = $derived.by(() => {
    const lines = this.current?.lines;
    if (!lines) return -1;
    const ms = player.position * 1000 + 250; // a touch early reads better
    let lo = 0;
    let hi = lines.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].t <= ms) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found;
  });
}

export const lyrics = new LyricsStore();
