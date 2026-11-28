// Lyrics: parsing LRC, and the optional online lookup at LRCLIB (https://lrclib.net, free, no key).

import { get, now, run, db } from './db.ts';
import type { LyricLine, Lyrics, Track } from './sources/types.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS lyrics_cache (
    track_id   TEXT PRIMARY KEY,
    value      TEXT,                 -- JSON Lyrics, or NULL = nothing found
    fetched_at INTEGER NOT NULL
  );
`);

/** Parse LRC ("[01:23.45] line"); returns plain text when there are no timestamps. */
export function parseLrc(raw: string, source: string): Lyrics | null {
  const text = raw.replace(/^﻿/, '').replace(/\r/g, '');
  const lines: LyricLine[] = [];
  let offset = 0;
  const plain: string[] = [];
  for (const row of text.split('\n')) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(row);
    if (off) {
      offset = Number(off[1]);
      continue;
    }
    if (/^\[(ar|ti|al|by|re|ve|length|au|#):/i.test(row)) continue;
    const stamps = [...row.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    const words = row.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '').replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim();
    if (stamps.length) {
      for (const m of stamps) {
        const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
        lines.push({ t: Math.max(0, Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac - offset), text: words });
      }
    }
    plain.push(words);
  }
  lines.sort((a, b) => a.t - b.t);
  const body = plain.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!body && !lines.length) return null;
  return { lines: lines.length >= 3 ? lines : null, text: body, source };
}

const WEEK = 7 * 86_400_000;

/** Look a track up on LRCLIB; cached (also "not found", for a week). */
export async function lrclib(t: Track): Promise<Lyrics | null> {
  const cached = get<{ value: string | null; fetched_at: number }>('SELECT value, fetched_at FROM lyrics_cache WHERE track_id = ?', t.id);
  if (cached && (cached.value || now() - cached.fetched_at < WEEK)) return cached.value ? (JSON.parse(cached.value) as Lyrics) : null;
  const url = new URL('https://lrclib.net/api/get');
  url.search = new URLSearchParams({
    artist_name: t.artist,
    track_name: t.title,
    album_name: t.album,
    duration: String(Math.round(t.duration / 1000)),
  }).toString();
  let found: Lyrics | null = null;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Roam (https://github.com/jpvaneerde/roam)' }, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const j = (await res.json()) as { syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean };
      if (j.instrumental) found = { lines: null, text: '♪ Instrumental ♪', source: 'LRCLIB' };
      else if (j.syncedLyrics) found = parseLrc(j.syncedLyrics, 'LRCLIB');
      else if (j.plainLyrics) found = { lines: null, text: j.plainLyrics.trim(), source: 'LRCLIB' };
    } else if (res.status !== 404) {
      return null; // a hiccup: don't remember it
    }
  } catch {
    return null;
  }
  run('INSERT OR REPLACE INTO lyrics_cache (track_id, value, fetched_at) VALUES (?, ?, ?)', t.id, found ? JSON.stringify(found) : null, now());
  return found;
}
