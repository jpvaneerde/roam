import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import { clientIp, requireUser, type Env } from '../auth.ts';
import { settings } from '../settings.ts';
import { addClient, canSeeJam, isHome, report as reportPresence, viewerHome } from '../live.ts';
import { command, endJam, getJam, JamError, joinJam, leaveJam, report as reportJam, startJam } from '../jams.ts';

export const live = new Hono<Env>();
live.use(requireUser);
live.use(async (_c, next) => {
  if (!settings().social.enabled) throw new HTTPException(404, { message: 'Listening together is turned off.' });
  await next();
});

const device = (v: unknown) => (typeof v === 'string' && /^[\w-]{6,64}$/.test(v) ? v : 'unknown');

/** The live channel (Server-Sent Events). */
live.get('/', (c) => {
  const u = c.get('user');
  const ip = clientIp(c);
  c.header('X-Accel-Buffering', 'no');
  c.header('Cache-Control', 'no-store');
  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: 'hello', data: JSON.stringify({ serverTime: Date.now(), home: isHome(ip) }) });
    const remove = addClient(u.id, device(c.req.query('device')), ip, stream);
    await new Promise<void>((resolve) => stream.onAbort(() => resolve()));
    remove();
  });
});

/** What this app plays now. */
live.post('/presence', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ deviceId?: string; track?: unknown; position?: number; playing?: boolean; output?: string }>();
  reportPresence(u.id, u.name, clientIp(c), { ...b, deviceId: device(b.deviceId) });
  return c.json({ ok: true });
});

/* ---------- jams ---------- */

live.post('/jams', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<Record<string, unknown>>();
  const j = startJam(u, device(b.deviceId), b);
  return c.json({ id: j.id });
});

/** The host's app: what it plays now. */
live.post('/jams/:id/report', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ deviceId?: string; trackId?: string; position?: number; playing?: boolean; label?: string }>();
  reportJam(c.req.param('id'), u.id, device(b.deviceId), b);
  return c.json({ ok: true });
});

live.post('/jams/:id/join', (c) => {
  const u = c.get('user');
  const j = getJam(c.req.param('id'));
  joinJam(j.id, u, canSeeJam(u.id, viewerHome(u.id, isHome(clientIp(c))), j));
  return c.json({ ok: true });
});

live.post('/jams/:id/leave', (c) => {
  leaveJam(c.req.param('id'), c.get('user').id);
  return c.json({ ok: true });
});

live.post('/jams/:id/command', async (c) => {
  await command(c.req.param('id'), c.get('user'), await c.req.json());
  return c.json({ ok: true });
});

live.delete('/jams/:id', (c) => {
  const u = c.get('user');
  endJam(c.req.param('id'), u, u.role === 'admin');
  return c.json({ ok: true });
});

live.onError((err, c) => {
  if (err instanceof JamError) return c.json({ error: err.message }, err.status as 400 | 403 | 404 | 409);
  throw err;
});
