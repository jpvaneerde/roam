// Mixes and radio: playlists made from a few understandable choices, picked fresh every time.
//
// 1. Start from: artists, a song, an album, genres, moods, your favourites, or anything (surprise).
// 2. How adventurous: familiar (mostly the start, songs you play), mix, or discover (mostly
//    similar artists, songs you haven't played).
// 3. Era (decades), length, at most N songs per artist, leave out what you played lately,
//    favourites only, and the order.
//
// Songs come from two pools: "core" (what you started from) and "related" (similar artists
// from the music server's metadata, and artists with the same style). The adventure level sets
// how much of each, and nudges played vs. never-played songs. Radio is the same engine asked for
// one batch at a time, leaving out what it already gave.

import { randomUUID } from 'node:crypto';
import { all, db, get, now, run } from './db.ts';
import type { Artist, MusicSource, Track } from './sources/types.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS mixes (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    rules      TEXT NOT NULL,
    covers     TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS mixes_user ON mixes (user_id, updated_at DESC);
`);

export const STARTS = ['artists', 'track', 'album', 'genres', 'moods', 'favourites', 'surprise'] as const;

export interface MixRules {
  start: (typeof STARTS)[number];
  artists: { id: string; name: string }[];
  genres: string[];
  moods: string[];
  trackId: string;
  albumId: string;
  adventure: 'familiar' | 'mix' | 'discover';
  decades: number[];
  minutes: number;
  /** At most this many songs per artist (0 = no limit). */
  perArtist: number;
  /** Leave out songs played in Roam in the last N days (0 = keep them). */
  skipRecentDays: number;
  order: 'shuffle' | 'oldest' | 'newest';
  favouritesOnly: boolean;
}

export const DEFAULT_RULES: MixRules = {
  start: 'surprise',
  artists: [],
  genres: [],
  moods: [],
  trackId: '',
  albumId: '',
  adventure: 'mix',
  decades: [],
  minutes: 60,
  perArtist: 3,
  skipRecentDays: 0,
  order: 'shuffle',
  favouritesOnly: false,
};

const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
const strs = (v: unknown, max = 20) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 80)).slice(0, max) : []);
const intIn = (v: unknown, min: number, max: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def);

export function cleanRules(input: unknown): MixRules {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    start: oneOf(r.start, STARTS, 'surprise'),
    artists: (Array.isArray(r.artists) ? r.artists : [])
      .filter((a): a is { id: string; name: string } => !!a && typeof a.id === 'string' && typeof a.name === 'string')
      .slice(0, 10)
      .map((a) => ({ id: a.id.slice(0, 40), name: a.name.slice(0, 100) })),
    genres: strs(r.genres),
    moods: strs(r.moods),
    trackId: typeof r.trackId === 'string' ? r.trackId.slice(0, 40) : '',
    albumId: typeof r.albumId === 'string' ? r.albumId.slice(0, 40) : '',
    adventure: oneOf(r.adventure, ['familiar', 'mix', 'discover'] as const, 'mix'),
    decades: (Array.isArray(r.decades) ? r.decades : []).map(Number).filter((d) => Number.isFinite(d) && d > 1000 && d < 3000).slice(0, 15),
    minutes: intIn(r.minutes, 10, 600, 60),
    perArtist: intIn(r.perArtist, 0, 50, 3),
    skipRecentDays: intIn(r.skipRecentDays, 0, 365, 0),
    order: oneOf(r.order, ['shuffle', 'oldest', 'newest'] as const, 'shuffle'),
    favouritesOnly: r.favouritesOnly === true,
  };
}

export interface Pick {
  track: Track;
  why: string;
  core: boolean;
}

/* ---------- small caches (radio asks again every few songs) ---------- */

const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, fn: () => Promise<T>, ms = 10 * 60_000): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value as Promise<T>;
  const value = fn();
  value.catch(() => cache.delete(key));
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) for (const k of [...cache.keys()].slice(0, 500)) cache.delete(k);
  return value;
}

const shuffle = <T>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/* ---------- building the pools ---------- */

async function artistTracks(src: MusicSource, id: string) {
  return cached(`at:${id}`, () => src.artistTracks(id));
}

/** Similar artists (from metadata) and artists sharing a style, with the reason. */
async function relatedArtists(src: MusicSource, lib: string, seeds: Artist[]) {
  const seedIds = new Set(seeds.map((s) => s.id));
  const out = new Map<string, { artist: Artist; why: string }>();
  const similar = seeds.flatMap((s) => (s.similar ?? []).map((name) => ({ name, of: s.name })));
  const found = await Promise.all(
    shuffle(similar)
      .slice(0, 14)
      .map(async (x) => ({ a: await cached(`fa:${lib}:${x.name.toLowerCase()}`, () => src.findArtist(lib, x.name)).catch(() => null), of: x.of })),
  );
  for (const f of found) if (f.a && !seedIds.has(f.a.id) && !out.has(f.a.id)) out.set(f.a.id, { artist: f.a, why: `Similar to ${f.of}` });

  const styles = [...new Set(seeds.flatMap((s) => s.styles ?? []))].slice(0, 4);
  const genres = [...new Set(seeds.flatMap((s) => s.genres ?? []))].slice(0, 3);
  const mates = async (field: 'style' | 'genre', values: string[]) =>
    values.length ? (await src.artists(lib, { start: 0, size: 12, sort: 'random', filters: { [field]: values } })).items : [];
  const [byStyle, byGenre] = await Promise.all([mates('style', styles).catch(() => []), out.size < 6 ? mates('genre', genres).catch(() => []) : []]);
  for (const a of byStyle) if (!seedIds.has(a.id) && !out.has(a.id)) out.set(a.id, { artist: a, why: `Same style as ${seeds[0]?.name ?? 'your pick'}` });
  for (const a of byGenre) if (!seedIds.has(a.id) && !out.has(a.id)) out.set(a.id, { artist: a, why: `${genres[0]}, like ${seeds[0]?.name ?? 'your pick'}` });
  return [...out.values()].slice(0, 14);
}

async function tracksOf(src: MusicSource, list: { artist: Artist; why: string }[], perArtist: number): Promise<Pick[]> {
  const lists = await Promise.all(
    list.map(async (x) => shuffle(await artistTracks(src, x.artist.id).catch(() => [] as Track[])).slice(0, perArtist).map((track) => ({ track, why: x.why, core: false }))),
  );
  return lists.flat();
}

async function seedArtists(src: MusicSource, r: MixRules): Promise<{ seeds: Artist[]; first: Track[] }> {
  if (r.start === 'artists') {
    const seeds = await Promise.all(r.artists.map((a) => cached(`ar:${a.id}`, () => src.artist(a.id)).then((x) => x.artist).catch(() => null)));
    return { seeds: seeds.filter((a): a is Artist => !!a), first: [] };
  }
  if (r.start === 'track' && r.trackId) {
    const t = await src.track(r.trackId);
    const a = t.artistId ? await cached(`ar:${t.artistId}`, () => src.artist(t.artistId!)).then((x) => x.artist).catch(() => null) : null;
    return { seeds: a ? [a] : [], first: [t] };
  }
  if (r.start === 'album' && r.albumId) {
    const { album, tracks } = await src.album(r.albumId);
    const a = album.artistId ? await cached(`ar:${album.artistId}`, () => src.artist(album.artistId!)).then((x) => x.artist).catch(() => null) : null;
    return { seeds: a ? [a] : [], first: tracks };
  }
  return { seeds: [], first: [] };
}

async function pools(src: MusicSource, lib: string, r: MixRules, want: number): Promise<{ core: Pick[]; related: Pick[] }> {
  const decadeFilter = r.decades.length ? { decade: r.decades } : {};
  const ratingFilter = r.favouritesOnly ? { rating: 4 } : {};
  const size = Math.min(200, Math.max(60, want * 4));

  if (r.start === 'artists' || r.start === 'track' || r.start === 'album') {
    const { seeds, first } = await seedArtists(src, r);
    const core: Pick[] = [];
    if (r.start === 'album') core.push(...first.map((track) => ({ track, why: `From ${first[0]?.album ?? 'the album'}`, core: true })));
    const own = await Promise.all(seeds.map(async (a) => (await artistTracks(src, a.id).catch(() => [] as Track[])).map((track) => ({ track, why: r.start === 'artists' ? `From ${a.name}` : `More by ${a.name}`, core: true }))));
    core.push(...own.flat());
    const related = await tracksOf(src, await relatedArtists(src, lib, seeds), 30);
    return { core, related };
  }

  if (r.start === 'genres' || r.start === 'moods') {
    const field = r.start === 'genres' ? 'genre' : 'mood';
    const values = r.start === 'genres' ? r.genres : r.moods;
    if (!values.length) return { core: [], related: [] };
    const [random, popular] = await Promise.all([
      src.tracks(lib, { start: 0, size, sort: 'random', filters: { [field]: values, ...decadeFilter, ...ratingFilter } }),
      src.tracks(lib, { start: 0, size: 60, sort: 'plays', desc: true, filters: { [field]: values, ...decadeFilter, ...ratingFilter } }),
    ]);
    const label = values.length === 1 ? values[0] : `${values.slice(0, -1).join(', ')} or ${values.at(-1)}`;
    const core = [...random.items, ...popular.items].map((track) => ({ track, why: label, core: true }));
    // Related: other artists in the same styles as the ones found.
    const artistIds = [...new Set(core.map((p) => p.track.artistId).filter((x): x is string => !!x))].slice(0, 3);
    const seeds = (await Promise.all(artistIds.map((id) => cached(`ar:${id}`, () => src.artist(id)).then((x) => x.artist).catch(() => null)))).filter((a): a is Artist => !!a);
    const related = await tracksOf(src, await relatedArtists(src, lib, seeds), 15);
    return { core, related };
  }

  if (r.start === 'favourites') {
    const [rated, played] = await Promise.all([
      src.tracks(lib, { start: 0, size: 150, sort: 'random', filters: { rating: 4, ...decadeFilter } }),
      src.tracks(lib, { start: 0, size: 150, sort: 'plays', desc: true, filters: { played: 'played', ...decadeFilter } }),
    ]);
    const core = [
      ...rated.items.map((track) => ({ track, why: `You rated it ${'★'.repeat(Math.round(track.rating ?? 4))}`, core: true })),
      ...played.items.map((track) => ({ track, why: track.plays === 1 ? 'Played once' : `Played ${track.plays} times`, core: true })),
    ];
    // Related: more by the artists you play most.
    const counts = new Map<string, { n: number; name: string }>();
    for (const p of core) if (p.track.artistId) counts.set(p.track.artistId, { n: (counts.get(p.track.artistId)?.n ?? 0) + 1, name: p.track.artist });
    const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6);
    const seeds = (await Promise.all(top.map(([id]) => cached(`ar:${id}`, () => src.artist(id)).then((x) => x.artist).catch(() => null)))).filter((a): a is Artist => !!a);
    const related = [
      ...(await tracksOf(src, seeds.map((a) => ({ artist: a, why: `More from ${a.name}` })), 20)),
      ...(await tracksOf(src, await relatedArtists(src, lib, seeds.slice(0, 3)), 15)),
    ];
    return { core, related };
  }

  // Surprise: anything.
  const random = await src.tracks(lib, { start: 0, size, sort: 'random', filters: { ...decadeFilter, ...ratingFilter } });
  return { core: random.items.map((track) => ({ track, why: 'Picked at random', core: true })), related: [] };
}

/* ---------- picking ---------- */

const SHARE = { familiar: 0.8, mix: 0.55, discover: 0.3 };

function score(p: Pick, adventure: MixRules['adventure']) {
  const plays = p.track.plays ?? 0;
  const rating = p.track.rating ?? 0;
  let s = Math.random();
  if (adventure === 'familiar') s += (plays > 0 ? 0.6 : 0) + rating * 0.12;
  if (adventure === 'mix') s += (plays > 0 ? 0.15 : 0.1) + rating * 0.05;
  if (adventure === 'discover') s += (plays === 0 ? 0.6 : plays > 3 ? -0.3 : 0) + rating * 0.03;
  return s;
}

function recentlyPlayed(userId: string, days: number): Set<string> {
  if (!days) return new Set();
  return new Set(all<{ track_id: string }>('SELECT DISTINCT track_id FROM plays WHERE user_id = ? AND played_at > ?', userId, now() - days * 86_400_000).map((r) => r.track_id));
}

export interface GenerateOptions {
  userId: string;
  lib: string;
  /** How many songs (radio); otherwise filled to rules.minutes. */
  count?: number;
  exclude?: string[];
  /** Radio: keep the order loose and ignore "order". */
  radio?: boolean;
}

export async function generate(src: MusicSource, rules: MixRules, o: GenerateOptions): Promise<Pick[]> {
  const targetMs = rules.minutes * 60_000;
  const wantGuess = o.count ?? Math.ceil(targetMs / 210_000);
  const { core, related } = await pools(src, o.lib, rules, wantGuess);

  const skip = recentlyPlayed(o.userId, rules.skipRecentDays);
  for (const id of o.exclude ?? []) skip.add(id);
  const ok = (p: Pick) => {
    const t = p.track;
    if (skip.has(t.id)) return false;
    if (rules.decades.length && !(t.year && rules.decades.includes(Math.floor(t.year / 10) * 10))) return false;
    if (rules.favouritesOnly && (t.rating ?? 0) < 4) return false;
    return true;
  };
  const rank = (list: Pick[]) =>
    list
      .filter(ok)
      .map((p) => ({ p, s: score(p, rules.adventure) }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.p);
  const coreRanked = rank(core);
  const relatedRanked = rank(related);

  // Take from each pool in proportion, keeping to the per-artist limit and skipping repeats.
  const share = related.length ? SHARE[rules.adventure] : 1;
  const picked: Pick[] = [];
  const seen = new Set<string>();
  const perArtist = new Map<string, number>();
  let ms = 0;
  const full = () => (o.count ? picked.length >= o.count : ms >= targetMs);
  const take = (p: Pick) => {
    const key = `${p.track.artist}|${p.track.title}`.toLowerCase().replace(/\s*\(.*?\)\s*/g, '');
    if (seen.has(p.track.id) || seen.has(key)) return false;
    const n = perArtist.get(p.track.artist) ?? 0;
    if (rules.perArtist && n >= rules.perArtist) return false;
    seen.add(p.track.id);
    seen.add(key);
    perArtist.set(p.track.artist, n + 1);
    picked.push(p);
    ms += p.track.duration || 210_000;
    return true;
  };
  // A mix or radio started from a song begins with that song.
  const seedTrack = rules.start === 'track' && !skip.has(rules.trackId) ? core.find((p) => p.track.id === rules.trackId) : undefined;
  if (seedTrack) take({ ...seedTrack, why: 'Where this started' });
  let ci = 0;
  let ri = 0;
  while (!full() && (ci < coreRanked.length || ri < relatedRanked.length)) {
    const coreSoFar = picked.filter((p) => p.core).length;
    const wantCore = picked.length === 0 ? share >= 0.5 : coreSoFar / picked.length < share;
    if ((wantCore && ci < coreRanked.length) || ri >= relatedRanked.length) take(coreRanked[ci++]);
    else take(relatedRanked[ri++]);
  }

  return order(picked, o.radio ? 'shuffle' : rules.order, !!seedTrack);
}

/** Order the picks; "shuffle" also keeps the same artist from playing twice in a row where it can. */
function order(picks: Pick[], how: MixRules['order'], keepFirst: boolean): Pick[] {
  const head = keepFirst && picks.length ? [picks[0]] : [];
  if (how === 'oldest' || how === 'newest') {
    const dir = how === 'oldest' ? 1 : -1;
    return [...head, ...picks.slice(head.length).sort((a, b) => ((a.track.year ?? 0) - (b.track.year ?? 0)) * dir)];
  }
  const rest = shuffle(picks.slice(head.length));
  const out: Pick[] = [...head];
  while (rest.length) {
    const prev = out.at(-1)?.track.artist;
    const i = rest.findIndex((p) => p.track.artist !== prev);
    out.push(...rest.splice(i < 0 ? 0 : i, 1));
  }
  return out;
}

/* ---------- saved mixes ---------- */

export interface MixRow {
  id: string;
  user_id: string;
  name: string;
  rules: string;
  covers: string;
  created_at: number;
  updated_at: number;
}

export function mixView(m: MixRow) {
  return { id: m.id, name: m.name, rules: cleanRules(JSON.parse(m.rules)), covers: JSON.parse(m.covers) as string[], updatedAt: m.updated_at };
}

export function listMixes(userId: string) {
  return all<MixRow>('SELECT * FROM mixes WHERE user_id = ? ORDER BY updated_at DESC', userId).map(mixView);
}

export function getMix(userId: string, id: string) {
  return get<MixRow>('SELECT * FROM mixes WHERE id = ? AND user_id = ?', id, userId);
}

export function saveMix(userId: string, id: string | null, name: string, rules: MixRules, covers: string[] = []) {
  const n = name.trim().slice(0, 60) || 'My mix';
  if (id) {
    run('UPDATE mixes SET name = ?, rules = ?, updated_at = ? WHERE id = ? AND user_id = ?', n, JSON.stringify(rules), now(), id, userId);
    if (covers.length) setCovers(id, covers);
    return getMix(userId, id);
  }
  const newId = randomUUID();
  run('INSERT INTO mixes (id, user_id, name, rules, covers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', newId, userId, n, JSON.stringify(rules), JSON.stringify(covers), now(), now());
  return getMix(userId, newId);
}

export function setCovers(id: string, covers: string[]) {
  run('UPDATE mixes SET covers = ? WHERE id = ?', JSON.stringify(covers.slice(0, 4)), id);
}

export function coversOf(picks: Pick[]) {
  return [...new Set(picks.map((p) => p.track.thumb).filter((t): t is string => !!t))].slice(0, 4);
}
