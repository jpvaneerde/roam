// A tiny fake Plex server for developing Roam without a real one.
// npm run dev:mock-plex  →  http://127.0.0.1:32400  (token: "mock-token")
// Makes a few short test tones (FLAC and MP3) and covers with ffmpeg the first time.

import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const PORT = Number(process.env.MOCK_PLEX_PORT || 32400);
const TOKEN = 'mock-token';
const DIR = join(import.meta.dirname, 'mock-media');
mkdirSync(DIR, { recursive: true });

const COLORS = ['0x10b981', '0x3b82f6', '0xf59e0b', '0xef4444', '0x8b5cf6', '0xec4899'];
const ARTISTS = [
  { name: 'The Night Grooves', country: 'Sweden', genre: ['Funk', 'Soul'], albums: [{ title: 'Midnight Vinyl', year: 1979, genre: ['Funk'], style: ['Disco'], mood: ['Groovy'], studio: 'Moonlight Records' }, { title: 'Second Spin', year: 1982, genre: ['Soul'], style: ['Boogie'], mood: ['Warm'], studio: 'Moonlight Records' }] },
  { name: 'Emerald Echo', country: 'Netherlands', genre: ['Rock'], albums: [{ title: 'Green Room Sessions', year: 1994, genre: ['Rock'], style: ['Indie Rock'], mood: ['Melancholy'], studio: 'Mock Records' }, { title: 'Live at the Pressing Plant', year: 1997, genre: ['Rock', 'Pop'], style: ['Alternative'], mood: ['Energetic'], studio: 'Mock Records' }] },
  { name: 'Retro Rocket', country: 'Netherlands', genre: ['Electronic'], albums: [{ title: 'Amber Skies', year: 2011, genre: ['Electronic'], style: ['Synthwave'], mood: ['Dreamy'], studio: 'Neon Press' }] },
  { name: 'Moonlight Funk Club', country: 'Sweden', genre: ['Funk'], albums: [{ title: 'Late Night Bounce', year: 1980, genre: ['Funk'], style: ['Disco'], mood: ['Groovy'], studio: 'Moonlight Records' }] },
  { name: 'Velvet Static', country: 'Netherlands', genre: ['Rock'], albums: [{ title: 'Feedback Garden', year: 1995, genre: ['Rock'], style: ['Indie Rock'], mood: ['Energetic'], studio: 'Mock Records' }] },
];
// Similar artists, like Plex's metadata agent gives them (names; not all are in the library).
const SIMILAR: Record<string, string[]> = {
  'The Night Grooves': ['Moonlight Funk Club', 'Kool & the Gang'],
  'Emerald Echo': ['Velvet Static', 'Radiohead'],
  'Velvet Static': ['Emerald Echo'],
  'Moonlight Funk Club': ['The Night Grooves'],
  'Retro Rocket': ['Daft Punk'],
};

// Tag lists like Plex keeps them: each name has a numeric key.
const TAGS: Record<string, Map<string, number>> = { genre: new Map(), style: new Map(), mood: new Map(), studio: new Map(), country: new Map() };
let tagKey = 1000;
const tag = (kind: string, name: string) => {
  const m = TAGS[kind];
  if (!m.has(name)) m.set(name, tagKey++);
  return { id: m.get(name), tag: name };
};

const LRC = `[ar:Mock]\n[00:00.50]This is a test tone\n[00:04.00]It hums along at one pitch\n[00:08.00]Roam keeps the words in time\n[00:12.00]Tap a line to jump there\n[00:16.00]Halfway through the tone\n[00:22.00]Still humming\n[00:28.00]Almost at the end\n[00:34.00]Goodbye, test tone`;
const TXT = 'Plain lyrics without timing.\nThey just scroll.\n\nSecond verse.';

type M = Record<string, unknown>;
const artists: M[] = [];
const albums: M[] = [];
const tracks: M[] = [];
let key = 100;
let added = 1_700_000_000;

for (const a of ARTISTS) {
  const artistKey = String(key++);
  artists.push({ ratingKey: artistKey, type: 'artist', title: a.name, titleSort: a.name, thumb: `/library/metadata/${artistKey}/thumb/1`, addedAt: added++, summary: `${a.name} is a band that only exists in Roam's test server.`, Genre: a.genre.map((g) => tag('genre', g)), Country: [tag('country', a.country)], Style: [...new Set(a.albums.flatMap((al) => al.style))].map((g) => tag('style', g)), Similar: (SIMILAR[a.name] ?? []).map((n) => ({ tag: n })), viewCount: 0 });
  for (const al of a.albums) {
    const albumKey = String(key++);
    const color = COLORS[albums.length % COLORS.length];
    albums.push({ ratingKey: albumKey, type: 'album', title: al.title, titleSort: al.title, parentTitle: a.name, parentRatingKey: artistKey, year: al.year, thumb: `/library/metadata/${albumKey}/thumb/1`, addedAt: added++, leafCount: 4, studio: al.studio, _studio: tag('studio', al.studio).id, Genre: al.genre.map((g) => tag('genre', g)), Style: al.style.map((g) => tag('style', g)), Mood: al.mood.map((g) => tag('mood', g)), userRating: albums.length * 2, viewCount: albums.length % 2, _color: color });
    for (let i = 1; i <= 4; i++) {
      const trackKey = String(key++);
      const mp3 = i === 4; // one small MP3 per album: Roam should send it as it is
      const file = join(DIR, `${trackKey}.${mp3 ? 'mp3' : 'flac'}`);
      if (!existsSync(file)) {
        const freq = 220 * Math.pow(2, (tracks.length % 12) / 12);
        execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=40`, '-ac', '2', ...(mp3 ? ['-b:a', '128k'] : []), file]);
      }
      tracks.push({
        ratingKey: trackKey, type: 'track', title: `Track ${i} (${Math.round(220 * Math.pow(2, (tracks.length % 12) / 12))} Hz)`, index: i, parentIndex: 1,
        parentTitle: al.title, parentRatingKey: albumKey, grandparentTitle: a.name, grandparentRatingKey: artistKey,
        parentThumb: `/library/metadata/${albumKey}/thumb/1`, parentYear: al.year, duration: 40_000, addedAt: added++, viewCount: i % 2, userRating: i * 2,
        Mood: [tag('mood', i % 2 ? 'Calm' : 'Upbeat')],
        Media: [{ duration: 40_000, bitrate: mp3 ? 128 : 900, audioCodec: mp3 ? 'mp3' : 'flac', container: mp3 ? 'mp3' : 'flac',
          Part: [{ key: `/library/parts/${trackKey}/1/file.${mp3 ? 'mp3' : 'flac'}`, container: mp3 ? 'mp3' : 'flac', size: statSync(file).size, _file: file,
            // Track 1 has timed lyrics (like a LyricSync .lrc next to the file), track 2 plain ones.
            Stream: i === 1 ? [{ id: Number(trackKey), streamType: 4, codec: 'lrc', format: 'lrc', key: `/library/streams/${trackKey}` }]
              : i === 2 ? [{ id: Number(trackKey), streamType: 4, codec: 'txt', format: 'txt', key: `/library/streams/${trackKey}` }] : [] }] }],
      });
    }
  }
}

function cover(k: string, color: string) {
  const f = join(DIR, `cover-${k}.jpg`);
  if (!existsSync(f)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=600x600`, '-frames:v', '1', f]);
  return f;
}

const strip = (m: M) => JSON.parse(JSON.stringify(m, (k, v) => (k.startsWith('_') ? undefined : v)));
const container = (items: M[], extra: M = {}) => ({ MediaContainer: { size: items.length, Metadata: items.map(strip), ...extra } });
const byKey = (k: string) => [...artists, ...albums, ...tracks].find((m) => m.ratingKey === k);

const app = new Hono();
app.use('*', async (c, next) => {
  const t = c.req.header('x-plex-token') ?? c.req.query('X-Plex-Token');
  if (t !== TOKEN) return c.text('Unauthorized', 401);
  await next();
});

app.get('/', (c) => c.json({ MediaContainer: { friendlyName: 'Mock Plex', version: '1.41.0-mock', machineIdentifier: 'mock-machine' } }));
app.get('/library/metadata/:key/allLeaves', (c) => {
  const k = c.req.param('key');
  return c.json(container(tracks.filter((t) => t.grandparentRatingKey === k)));
});
app.post('/playlists', (c) => {
  console.log('playlist', c.req.query('title'), c.req.query('uri'));
  return c.json({ MediaContainer: { size: 1 } });
});
app.get('/library/sections', (c) => c.json({ MediaContainer: { Directory: [{ key: '1', type: 'artist', title: 'Music' }, { key: '2', type: 'movie', title: 'Movies' }] } }));
app.get('/library/sections/1/all', (c) => {
  const type = c.req.query('type');
  let list = type === '8' ? artists : type === '9' ? albums : tracks;
  const sort = c.req.query('sort') ?? '';
  list = list.filter((m) => matches(m, c.req.queries(), type ?? ''));
  const desc = sort.split(',')[0].endsWith(':desc');
  const field = sort.split(',')[0].replace(/:desc$/, '');
  if (field === 'addedAt' || field === 'viewCount' || field === 'userRating' || field === 'duration') {
    list.sort((a, b) => ((a[field] as number) ?? 0) - ((b[field] as number) ?? 0));
    if (desc) list.reverse();
  } else if (sort === 'random') {
    list.sort(() => Math.random() - 0.5);
  } else if (field.includes('year')) {
    list.sort((a, b) => yearOf(a) - yearOf(b));
    if (desc) list.reverse();
  } else {
    list.sort((a, b) => String(a.titleSort ?? a.title).localeCompare(String(b.titleSort ?? b.title)));
    if (desc) list.reverse();
  }
  const start = Number(c.req.query('X-Plex-Container-Start') ?? 0);
  const size = Number(c.req.query('X-Plex-Container-Size') ?? 50);
  return c.json(container(list.slice(start, start + size), { totalSize: list.length }));
});
// Filter lists, e.g. /library/sections/1/genre?type=9
app.get('/library/sections/1/:dir{(genre|style|mood|studio|country|decade)}', (c) => {
  const dir = c.req.param('dir');
  const type = c.req.query('type');
  const pool = type === '8' ? artists : type === '10' ? tracks : albums;
  if (dir === 'decade') {
    const ds = [...new Set(pool.map((m) => Math.floor(yearOf(m) / 10) * 10))].filter(Boolean);
    return c.json({ MediaContainer: { Directory: ds.map((d) => ({ key: String(d), title: `${d}s` })) } });
  }
  const field = { genre: 'Genre', style: 'Style', mood: 'Mood', country: 'Country', studio: '' }[dir]!;
  const names = new Set<string>();
  for (const m of pool) {
    if (dir === 'studio' && m.studio) names.add(String(m.studio));
    for (const t of (m[field] as { tag: string }[] | undefined) ?? []) names.add(t.tag);
  }
  const kind = dir;
  return c.json({ MediaContainer: { Directory: [...names].map((n) => ({ key: String(TAGS[kind].get(n)), title: n })) } });
});
app.get('/library/streams/:id', (c) => {
  const t = tracks.find((x) => x.ratingKey === c.req.param('id'));
  const st = (((t?.Media as M[])?.[0]?.Part as M[])?.[0]?.Stream as M[] | undefined)?.[0];
  if (!st) return c.text('Not found', 404);
  return c.text(st.codec === 'lrc' ? LRC : TXT);
});
app.get('/library/metadata/:key/children', (c) => {
  const k = c.req.param('key');
  return c.json(container([...albums, ...tracks].filter((m) => m.parentRatingKey === k)));
});
app.get('/library/metadata/:key', (c) => {
  const m = byKey(c.req.param('key'));
  return m ? c.json(container([m])) : c.text('Not found', 404);
});
app.get('/hubs/search', (c) => {
  const q = (c.req.query('query') ?? '').toLowerCase();
  const hit = (m: M) => String(m.title).toLowerCase().includes(q);
  return c.json({ MediaContainer: { Hub: [
    { type: 'artist', Metadata: artists.filter(hit).map(strip) },
    { type: 'album', Metadata: albums.filter(hit).map(strip) },
    { type: 'track', Metadata: tracks.filter(hit).map(strip) },
  ] } });
});
app.get('/photo/:/transcode', (c) => {
  const ref = c.req.query('url') ?? '';
  const k = ref.split('/')[3];
  const m = byKey(k);
  const color = (m?._color as string) ?? COLORS[Number(k) % COLORS.length];
  return new Response(readFileSync(cover(k, color)), { headers: { 'Content-Type': 'image/jpeg' } });
});
app.get('/:/scrobble', (c) => {
  console.log('scrobble', c.req.query('key'));
  return c.json({});
});
app.get('/library/parts/:id/:ts/:name', (c) => {
  const t = tracks.find((x) => x.ratingKey === c.req.param('id'));
  const file = ((t?.Media as M[])?.[0]?.Part as M[])?.[0]?._file as string | undefined;
  if (!file) return c.text('Not found', 404);
  const size = statSync(file).size;
  const type = file.endsWith('.mp3') ? 'audio/mpeg' : 'audio/flac';
  const range = /bytes=(\d*)-(\d*)/.exec(c.req.header('range') ?? '');
  if (range) {
    const start = Number(range[1] || 0);
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
      status: 206,
      headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' },
    });
  }
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
});

function yearOf(m: M): number {
  if (m.year) return m.year as number;
  const album = albums.find((a) => a.ratingKey === m.parentRatingKey);
  return (album?.year as number) ?? 0;
}

/** Enough of Plex's filter language for Roam: field=a,b  field>>=n  field<<=n  title contains. */
function matches(m: M, q: Record<string, string[]>, type: string): boolean {
  const album = type === '10' ? albums.find((a) => a.ratingKey === m.parentRatingKey) : m;
  const artist = artists.find((a) => a.ratingKey === (type === '8' ? m.ratingKey : type === '9' ? m.parentRatingKey : m.grandparentRatingKey));
  for (const [rawKey, vals] of Object.entries(q)) {
    if (rawKey === 'type' || rawKey === 'sort' || rawKey.startsWith('X-Plex')) continue;
    const v = vals[0];
    const op = rawKey.endsWith('>>') ? '>=' : rawKey.endsWith('<<') ? '<=' : '=';
    const key = rawKey.replace(/(>>|<<)$/, '');
    const ids = v.split(',');
    const tagHit = (obj: M | undefined, field: string) => ((obj?.[field] as { id: number }[] | undefined) ?? []).some((t) => ids.includes(String(t.id)));
    const contains = (s: unknown) => String(s ?? '').toLowerCase().includes(v.toLowerCase());
    const cmp = (n: number, target: number) => (op === '>=' ? n >= target : op === '<=' ? n <= target : n === target);
    let ok = true;
    switch (key) {
      case 'title': ok = contains(m.title); break;
      case 'artist.title': ok = contains(artist?.title); break;
      case 'album.title': ok = contains(album?.title); break;
      case 'genre': ok = tagHit(m, 'Genre'); break;
      case 'album.genre': ok = tagHit(album, 'Genre'); break;
      case 'style': ok = tagHit(m, 'Style'); break;
      case 'album.style': ok = tagHit(album, 'Style'); break;
      case 'mood': ok = tagHit(m, 'Mood'); break;
      case 'country': ok = tagHit(m, 'Country'); break;
      case 'artist.country': ok = tagHit(artist, 'Country'); break;
      case 'studio': case 'album.studio': ok = ids.includes(String(album?._studio)); break;
      case 'decade': case 'album.decade': ok = ids.includes(String(Math.floor(yearOf(album ?? m) / 10) * 10)); break;
      case 'year': case 'album.year': ok = cmp(yearOf(album ?? m), Number(v)); break;
      case 'viewCount': ok = cmp((m.viewCount as number) ?? 0, Number(v)); break;
      case 'userRating': ok = cmp((m.userRating as number) ?? 0, Number(v)); break;
      case 'addedAt': ok = true; break;
      default: ok = true;
    }
    if (!ok) return false;
  }
  return true;
}

serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, () => {
  console.log(`Mock Plex on http://127.0.0.1:${PORT}  token: ${TOKEN}  (${artists.length} artists, ${albums.length} albums, ${tracks.length} tracks)`);
});
