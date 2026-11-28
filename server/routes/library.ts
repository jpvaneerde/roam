import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireUser, type Env } from '../auth.ts';
import { all, get, now, run } from '../db.ts';
import { source } from '../sources/index.ts';
import { DESC_BY_DEFAULT, SORTS, type Album, type Filters, type Kind, type Library, type MusicSource } from '../sources/types.ts';
import { lrclib } from '../lyrics.ts';
import { settings, QUALITIES, type Quality } from '../settings.ts';
import { parsePrefs } from '../prefs.ts';
import { direct, plan, transcode } from '../stream.ts';

export const library = new Hono<Env>();
library.use(requireUser);

function src(): MusicSource {
  const s = source();
  if (!s) throw new HTTPException(503, { message: 'No music server is set up yet. An admin can connect Plex on the admin page.' });
  return s;
}

/* ---------- libraries ---------- */

let libCache: { at: number; key: string; libs: Library[] } | null = null;

export async function enabledLibraries(): Promise<Library[]> {
  const s = settings();
  const key = `${s.plex.url}|${s.plex.libraries.join(',')}`;
  if (libCache && libCache.key === key && Date.now() - libCache.at < 5 * 60_000) return libCache.libs;
  const libs = (await src().libraries()).filter((l) => !s.plex.libraries.length || s.plex.libraries.includes(l.id));
  libCache = { at: Date.now(), key, libs };
  return libs;
}

export function forgetLibraries() {
  libCache = null;
}

/** The library asked for, if allowed; otherwise the first one. */
async function lib(asked: string | undefined): Promise<string> {
  const libs = await enabledLibraries();
  if (!libs.length) throw new HTTPException(404, { message: 'There is no music library on the music server (or none is turned on).' });
  return libs.find((l) => l.id === asked)?.id ?? libs[0].id;
}

const int = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
};

library.get('/libraries', async (c) => c.json({ libraries: await enabledLibraries() }));

library.get('/home', async (c) => {
  const s = settings();
  const l = await lib(c.req.query('lib'));
  const recentlyAdded = await src().recentlyAdded(l, 24);
  let recentlyPlayed: Album[] = [];
  if (s.features.recentlyPlayed) {
    const ids = all<{ album_id: string }>(
      'SELECT album_id, MAX(played_at) last FROM plays WHERE user_id = ? AND album_id IS NOT NULL GROUP BY album_id ORDER BY last DESC LIMIT 12',
      c.get('user').id,
    ).map((r) => r.album_id);
    const found = await Promise.all(ids.map((id) => src().album(id).then((r) => r.album).catch(() => null)));
    recentlyPlayed = found.filter((a): a is Album => !!a);
  }
  return c.json({ recentlyAdded, recentlyPlayed });
});

/* ---------- browsing with filters ---------- */

const list = (v: string | undefined, max = 20) =>
  v ? v.split(',').map((x) => x.trim().slice(0, 80)).filter(Boolean).slice(0, max) : undefined;
const num = (v: string | undefined, min: number, max: number) => {
  const n = Number(v);
  return v && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined;
};

/** Filters from the query string: ?genre=Rock,Jazz&decade=1980&yearFrom=1984&played=unplayed&q=love */
function filtersFrom(q: Record<string, string>): Filters {
  return {
    q: q.q?.trim().slice(0, 100) || undefined,
    artist: q.artist?.trim().slice(0, 100) || undefined,
    album: q.album?.trim().slice(0, 100) || undefined,
    genre: list(q.genre),
    style: list(q.style),
    mood: list(q.mood),
    label: list(q.label),
    country: list(q.country),
    decade: list(q.decade)?.map(Number).filter((n) => Number.isFinite(n) && n > 1000 && n < 3000),
    yearFrom: num(q.yearFrom, 1000, 3000),
    yearTo: num(q.yearTo, 1000, 3000),
    played: q.played === 'played' || q.played === 'unplayed' ? q.played : undefined,
    rating: num(q.rating, 1, 5),
    addedDays: num(q.addedDays, 1, 3650),
  };
}

function browseOpts<S extends string>(q: Record<string, string>, sorts: readonly S[], def: S) {
  const sort = (sorts as readonly string[]).includes(q.sort) ? (q.sort as S) : def;
  return {
    start: int(q.start, 0, 0, 1e6),
    size: int(q.size, 60, 1, 200),
    sort,
    desc: q.dir === 'desc' || (q.dir !== 'asc' && DESC_BY_DEFAULT.has(sort)),
    filters: filtersFrom(q),
  };
}

library.get('/artists', async (c) => {
  const q = c.req.query();
  return c.json(await src().artists(await lib(q.lib), browseOpts(q, SORTS.artist, 'name')));
});

library.get('/albums', async (c) => {
  const q = c.req.query();
  return c.json(await src().albums(await lib(q.lib), browseOpts(q, SORTS.album, 'added')));
});

library.get('/tracks', async (c) => {
  if (!settings().features.browseSongs) throw new HTTPException(404, { message: 'Browsing songs is turned off.' });
  const q = c.req.query();
  return c.json(await src().tracks(await lib(q.lib), browseOpts(q, SORTS.track, 'title')));
});

library.get('/filters', async (c) => {
  const kind = (['album', 'artist', 'track'].includes(c.req.query('kind') ?? '') ? c.req.query('kind') : 'album') as Kind;
  return c.json(await src().filterOptions(await lib(c.req.query('lib')), kind));
});

library.get('/lyrics/:id', async (c) => {
  const s = settings();
  if (!s.features.lyrics) throw new HTTPException(404, { message: 'Lyrics are turned off.' });
  const id = c.req.param('id');
  const own = await src().lyrics(id).catch(() => null);
  if (own) return c.json({ lyrics: own });
  if (s.lyrics.lrclib) {
    const t = await src().track(id);
    return c.json({ lyrics: await lrclib(t) });
  }
  return c.json({ lyrics: null });
});

library.get('/artists/:id', async (c) => c.json(await src().artist(c.req.param('id'))));
library.get('/albums/:id', async (c) => c.json(await src().album(c.req.param('id'))));
library.get('/tracks/:id', async (c) => c.json({ track: await src().track(c.req.param('id')) }));

library.get('/search', async (c) => {
  if (!settings().features.search) throw new HTTPException(404, { message: 'Search is turned off.' });
  const q = (c.req.query('q') ?? '').trim().slice(0, 100);
  if (q.length < 2) return c.json({ artists: [], albums: [], tracks: [] });
  return c.json(await src().search(await lib(c.req.query('lib')), q));
});

library.get('/random', async (c) => {
  const tracks = await src().randomTracks(await lib(c.req.query('lib')), int(c.req.query('size'), 50, 1, 200));
  return c.json({ tracks });
});

/* ---------- pictures ---------- */

library.get('/art', async (c) => {
  const ref = c.req.query('p') ?? '';
  // Round sizes so the browser cache and Plex's cache are reused.
  const want = int(c.req.query('s'), 300, 48, 1600);
  const size = [64, 128, 200, 300, 450, 600, 900, 1200, 1600].find((x) => x >= want) ?? 1600;
  const a = await src().art(ref, size);
  const res = await fetch(a.url, { headers: a.headers, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res?.ok) return c.body(null, 404);
  return new Response(res.body, {
    headers: {
      'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
      'Cache-Control': 'private, max-age=604800, immutable',
    },
  });
});

/* ---------- playing ---------- */

function quality(q: string | undefined, userPrefs: string): Quality {
  const s = settings();
  const asked = (QUALITIES as readonly string[]).includes(q ?? '') ? (q as Quality) : (parsePrefs(userPrefs).quality || s.streaming.defaultQuality);
  return asked === 'original' && !s.streaming.allowOriginal ? 'high' : asked;
}

/** How a track will be streamed, and the address to stream it from. */
library.get('/play/:id', async (c) => {
  const id = c.req.param('id');
  const q = quality(c.req.query('q'), c.get('user').prefs);
  const file = await src().file(id);
  const p = plan(file, q, settings());
  return c.json({
    url: `/api/stream/${encodeURIComponent(id)}?q=${q}`,
    mode: p.mode,
    quality: q,
    codec: p.mode === 'direct' ? file.codec : p.format,
    bitrate: p.mode === 'direct' ? file.bitrate : p.bitrate,
    sourceCodec: file.codec,
    sourceBitrate: file.bitrate,
  });
});

library.get('/stream/:id', async (c) => {
  const q = quality(c.req.query('q'), c.get('user').prefs);
  const file = await src().file(c.req.param('id'));
  const p = plan(file, q, settings());
  if (p.mode === 'direct') return direct(file, c.req.raw);
  return transcode(file, p, Math.max(0, Number(c.req.query('t')) || 0), c.req.raw);
});

library.get('/download/:id', async (c) => {
  if (!settings().streaming.allowDownload) throw new HTTPException(403, { message: 'Downloads are turned off.' });
  const id = c.req.param('id');
  const [file, track] = await Promise.all([src().file(id), src().track(id)]);
  const name = `${track.artist} - ${track.title}.${(file.container ?? 'audio').toLowerCase()}`.replace(/[\\/:*?"<>|]/g, '_');
  return direct(file, c.req.raw, name);
});

/** The player reports a track as played (after half of it, or 4 minutes). */
library.post('/plays', async (c) => {
  const b = await c.req.json<{ trackId?: string; albumId?: string | null }>();
  if (!b.trackId || typeof b.trackId !== 'string') throw new HTTPException(400, { message: 'Which track?' });
  run('INSERT INTO plays (user_id, track_id, album_id, played_at) VALUES (?, ?, ?, ?)', c.get('user').id, b.trackId.slice(0, 64), b.albumId ? String(b.albumId).slice(0, 64) : null, now());
  if (settings().plex.scrobble) void src().scrobble(b.trackId);
  return c.json({ ok: true });
});

/* ---------- the queue (follows you between devices) ---------- */

library.get('/queue', (c) => {
  const row = get<{ state: string; updated_at: number }>('SELECT state, updated_at FROM queues WHERE user_id = ?', c.get('user').id);
  return c.json({ queue: row ? JSON.parse(row.state) : null, updatedAt: row?.updated_at ?? 0 });
});

library.put('/queue', async (c) => {
  const text = await c.req.text();
  if (text.length > 2_000_000) throw new HTTPException(413, { message: 'That queue is too long.' });
  const state = JSON.parse(text);
  run('INSERT OR REPLACE INTO queues (user_id, state, updated_at) VALUES (?, ?, ?)', c.get('user').id, JSON.stringify(state), now());
  return c.json({ ok: true });
});
