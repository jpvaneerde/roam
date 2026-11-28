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
  { name: 'The Night Grooves', albums: [{ title: 'Midnight Vinyl', year: 1979 }, { title: 'Second Spin', year: 1982 }] },
  { name: 'Emerald Echo', albums: [{ title: 'Green Room Sessions', year: 1994 }, { title: 'Live at the Pressing Plant', year: 1997 }] },
  { name: 'Retro Rocket', albums: [{ title: 'Amber Skies', year: 2011 }] },
];

type M = Record<string, unknown>;
const artists: M[] = [];
const albums: M[] = [];
const tracks: M[] = [];
let key = 100;
let added = 1_700_000_000;

for (const a of ARTISTS) {
  const artistKey = String(key++);
  artists.push({ ratingKey: artistKey, type: 'artist', title: a.name, titleSort: a.name, thumb: `/library/metadata/${artistKey}/thumb/1`, addedAt: added++ , summary: `${a.name} is a band that only exists in Roam's test server.`, Genre: [{ tag: 'Test' }] });
  for (const al of a.albums) {
    const albumKey = String(key++);
    const color = COLORS[albums.length % COLORS.length];
    albums.push({ ratingKey: albumKey, type: 'album', title: al.title, titleSort: al.title, parentTitle: a.name, parentRatingKey: artistKey, year: al.year, thumb: `/library/metadata/${albumKey}/thumb/1`, addedAt: added++, leafCount: 4, studio: 'Mock Records', _color: color });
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
        parentThumb: `/library/metadata/${albumKey}/thumb/1`, duration: 40_000, addedAt: added++,
        Media: [{ duration: 40_000, bitrate: mp3 ? 128 : 900, audioCodec: mp3 ? 'mp3' : 'flac', container: mp3 ? 'mp3' : 'flac',
          Part: [{ key: `/library/parts/${trackKey}/1/file.${mp3 ? 'mp3' : 'flac'}`, container: mp3 ? 'mp3' : 'flac', size: statSync(file).size, _file: file }] }],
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

app.get('/', (c) => c.json({ MediaContainer: { friendlyName: 'Mock Plex', version: '1.41.0-mock' } }));
app.get('/library/sections', (c) => c.json({ MediaContainer: { Directory: [{ key: '1', type: 'artist', title: 'Music' }, { key: '2', type: 'movie', title: 'Movies' }] } }));
app.get('/library/sections/1/all', (c) => {
  const type = c.req.query('type');
  let list = type === '8' ? artists : type === '9' ? albums : tracks;
  const sort = c.req.query('sort') ?? '';
  list = [...list];
  if (sort.startsWith('addedAt')) list.sort((a, b) => (b.addedAt as number) - (a.addedAt as number));
  else if (sort === 'random') list.sort(() => Math.random() - 0.5);
  else if (sort.startsWith('year')) list.sort((a, b) => (b.year as number) - (a.year as number));
  else list.sort((a, b) => String(a.titleSort ?? a.title).localeCompare(String(b.titleSort ?? b.title)));
  const start = Number(c.req.query('X-Plex-Container-Start') ?? 0);
  const size = Number(c.req.query('X-Plex-Container-Size') ?? 50);
  return c.json(container(list.slice(start, start + size), { totalSize: list.length }));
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

serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, () => {
  console.log(`Mock Plex on http://127.0.0.1:${PORT}  token: ${TOKEN}  (${artists.length} artists, ${albums.length} albums, ${tracks.length} tracks)`);
});
