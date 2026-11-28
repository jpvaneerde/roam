import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireUser, type Env } from '../auth.ts';
import { run } from '../db.ts';
import { settings } from '../settings.ts';
import { source } from '../sources/index.ts';
import { cleanRules, coversOf, generate, getMix, listMixes, mixView, saveMix, setCovers, type Pick } from '../mixes.ts';
import { enabledLibraries } from './library.ts';

export const mixes = new Hono<Env>();
mixes.use(requireUser);
mixes.use(async (_c, next) => {
  if (!settings().features.mixes) throw new HTTPException(404, { message: 'Mixes are turned off.' });
  await next();
});

const bad = (msg: string, status: 400 | 403 | 404 = 400) => new HTTPException(status, { message: msg });

function src() {
  const s = source();
  if (!s) throw new HTTPException(503, { message: 'No music server is set up yet.' });
  return s;
}

async function lib(asked: unknown) {
  const libs = await enabledLibraries();
  if (!libs.length) throw bad('There is no music library.', 404);
  return libs.find((l) => l.id === asked)?.id ?? libs[0].id;
}

const out = (picks: Pick[]) => picks.map((p) => ({ ...p.track, why: p.why }));

mixes.get('/', (c) => c.json({ mixes: listMixes(c.get('user').id) }));

/** Make a mix from rules without saving it (the builder's preview, quick mixes). */
mixes.post('/generate', async (c) => {
  const b = await c.req.json<{ rules?: unknown; lib?: string }>();
  const rules = cleanRules(b.rules);
  const picks = await generate(src(), rules, { userId: c.get('user').id, lib: await lib(b.lib) });
  return c.json({ tracks: out(picks), covers: coversOf(picks) });
});

/** One batch for a radio: more songs like the start, leaving out what it already played. */
mixes.post('/radio', async (c) => {
  const b = await c.req.json<{ rules?: unknown; lib?: string; exclude?: unknown; size?: number }>();
  const rules = cleanRules(b.rules);
  const exclude = Array.isArray(b.exclude) ? b.exclude.filter((x): x is string => typeof x === 'string').slice(-1000) : [];
  const size = Math.min(50, Math.max(5, Number(b.size) || 20));
  let picks = await generate(src(), rules, { userId: c.get('user').id, lib: await lib(b.lib), count: size, exclude, radio: true });
  // A small library runs dry: start over rather than stop (that's the point of a radio).
  if (picks.length < 3 && exclude.length) picks = await generate(src(), rules, { userId: c.get('user').id, lib: await lib(b.lib), count: size, exclude: exclude.slice(-15), radio: true });
  return c.json({ tracks: out(picks) });
});

mixes.post('/', async (c) => {
  const b = await c.req.json<{ name?: string; rules?: unknown; covers?: unknown }>();
  const covers = Array.isArray(b.covers) ? b.covers.filter((x): x is string => typeof x === 'string').slice(0, 4) : [];
  const m = saveMix(c.get('user').id, null, String(b.name ?? ''), cleanRules(b.rules), covers);
  return c.json({ mix: mixView(m!) });
});

mixes.put('/:id', async (c) => {
  const u = c.get('user');
  const existing = getMix(u.id, c.req.param('id'));
  if (!existing) throw bad('No such mix.', 404);
  const b = await c.req.json<{ name?: string; rules?: unknown; covers?: unknown }>();
  const covers = Array.isArray(b.covers) ? b.covers.filter((x): x is string => typeof x === 'string').slice(0, 4) : [];
  const m = saveMix(u.id, existing.id, b.name ?? existing.name, b.rules ? cleanRules(b.rules) : cleanRules(JSON.parse(existing.rules)), covers);
  return c.json({ mix: mixView(m!) });
});

mixes.delete('/:id', (c) => {
  run('DELETE FROM mixes WHERE id = ? AND user_id = ?', c.req.param('id'), c.get('user').id);
  return c.json({ ok: true });
});

/** A saved mix, picked fresh. */
mixes.post('/:id/generate', async (c) => {
  const u = c.get('user');
  const m = getMix(u.id, c.req.param('id'));
  if (!m) throw bad('No such mix.', 404);
  const b = await c.req.json<{ lib?: string }>().catch(() => ({}) as { lib?: string });
  const picks = await generate(src(), cleanRules(JSON.parse(m.rules)), { userId: u.id, lib: await lib(b.lib) });
  const covers = coversOf(picks);
  if (covers.length) setCovers(m.id, covers);
  return c.json({ mix: { ...mixView(m), covers }, tracks: out(picks) });
});

/** Save a list as a playlist in Plex (admins: it lands in the Plex owner's account, e.g. for Plexamp). */
mixes.post('/to-plex', async (c) => {
  if (c.get('user').role !== 'admin') throw bad('Only admins can save playlists to Plex.', 403);
  const b = await c.req.json<{ name?: string; trackIds?: unknown }>();
  const ids = Array.isArray(b.trackIds) ? b.trackIds.filter((x): x is string => typeof x === 'string' && /^\w+$/.test(x)).slice(0, 1000) : [];
  if (!ids.length) throw bad('No songs to save.');
  const s = src();
  if (!s.savePlaylist) throw bad("This music server can't save playlists.");
  await s.savePlaylist(String(b.name ?? 'Roam mix').slice(0, 100), ids);
  return c.json({ ok: true });
});
