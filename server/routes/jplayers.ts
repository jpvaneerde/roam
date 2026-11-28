import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireUser, type Env } from '../auth.ts';
import { settings } from '../settings.ts';
import { appendKeys, control, JPlayerError, listPlayers, playKeys, state } from '../jplayers.ts';

export const jplayers = new Hono<Env>();
jplayers.use(requireUser);
jplayers.use(async (c, next) => {
  const s = settings().jplayer;
  if (!s.hubUrl) throw new HTTPException(404, { message: 'No JPlayer hub is set up.' });
  if (s.who === 'admins' && c.get('user').role !== 'admin') throw new HTTPException(403, { message: 'Only admins can play on the JPlayers.' });
  await next();
});

const keysFrom = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && /^\d+$/.test(x)).slice(0, 1000) : []);

jplayers.get('/', async (c) => {
  const players = await listPlayers(c.req.query('fresh') === '1');
  return c.json({ players: players.map(({ base: _base, ...p }) => p) });
});

jplayers.get('/:id/state', async (c) => c.json(await state(c.req.param('id'))));

jplayers.post('/:id/play', async (c) => {
  const b = await c.req.json<{ trackIds?: unknown; index?: number }>();
  const keys = keysFrom(b.trackIds);
  if (!keys.length) throw new HTTPException(400, { message: 'Nothing to play.' });
  await playKeys(c.req.param('id'), keys, Number(b.index) || 0);
  return c.json({ ok: true });
});

jplayers.post('/:id/append', async (c) => {
  const b = await c.req.json<{ trackIds?: unknown }>();
  const keys = keysFrom(b.trackIds);
  if (!keys.length) return c.json({ ok: true });
  return c.json(await appendKeys(c.req.param('id'), keys));
});

jplayers.post('/:id/control', async (c) => {
  const b = await c.req.json<{ action?: string; value?: number }>();
  await control(c.req.param('id'), String(b.action ?? ''), b.value);
  return c.json({ ok: true });
});

jplayers.onError((err, c) => {
  if (err instanceof JPlayerError) return c.json({ error: err.message }, err.status as 400 | 404 | 409 | 502);
  throw err;
});
