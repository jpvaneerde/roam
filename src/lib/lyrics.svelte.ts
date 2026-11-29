// Lyrics: fetched once per track (kept for the session), and which line is sung at a position.

import { api, type Lyrics } from './server';

const cache = new Map<string, Lyrics | null>();
const pending = new Map<string, Promise<Lyrics | null>>();

export function fetchLyrics(id: string): Promise<Lyrics | null> {
  if (cache.has(id)) return Promise.resolve(cache.get(id)!);
  let p = pending.get(id);
  if (!p) {
    p = api
      .get<{ lyrics: Lyrics | null }>(`/lyrics/${encodeURIComponent(id)}`)
      .then((r) => {
        cache.set(id, r.lyrics);
        return r.lyrics;
      })
      .finally(() => pending.delete(id));
    pending.set(id, p);
  }
  return p;
}

export function cachedLyrics(id: string) {
  return cache.get(id);
}

/** Index of the line sung at this position (seconds), or -1. */
export function lineAt(lyrics: Lyrics | null, seconds: number) {
  const lines = lyrics?.lines;
  if (!lines) return -1;
  const ms = seconds * 1000 + 250; // a touch early reads better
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
}
