import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import { clientIp, requireUser, type Env } from '../auth.ts';
import { settings } from '../settings.ts';
import { addClient, command, endJam, getJam, isHome, joinJam, JamError, leaveJam, report, setJamState, startJam } from '../live.ts';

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
  const home = isHome(ip);
  c.header('X-Accel-Buffering', 'no');
  c.header('Cache-Control', 'no-store');
  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: 'hello', data: JSON.stringify({ serverTime: Date.now(), home }) });
    const remove = addClient(u.id, device(c.req.query('device')), ip, stream);
    await new Promise<void>((resolve) => stream.onAbort(() => resolve()));
    remove();
  });
});

/** What this app plays now. */
live.post('/presence', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ deviceId?: string; track?: unknown; position?: number; playing?: boolean; output?: string }>();
  report(u.id, u.name, clientIp(c), { ...b, deviceId: device(b.deviceId) });
  return c.json({ ok: true });
});

/* ---------- jams ---------- */

live.post('/jams', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ deviceId?: string; name?: string; visibility?: string; membersCanSkip?: boolean; state?: unknown }>();
  const j = startJam(u, device(b.deviceId), b);
  return c.json({ id: j.id });
});

live.put('/jams/:id/state', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ deviceId?: string; state?: unknown }>();
  setJamState(c.req.param('id'), u.id, device(b.deviceId), b.state);
  return c.json({ ok: true });
});

live.post('/jams/:id/join', (c) => {
  const u = c.get('user');
  joinJam(c.req.param('id'), u, isHome(clientIp(c)));
  return c.json({ ok: true });
});

live.post('/jams/:id/leave', (c) => {
  leaveJam(c.req.param('id'), c.get('user').id);
  return c.json({ ok: true });
});

live.post('/jams/:id/command', async (c) => {
  command(c.req.param('id'), c.get('user'), await c.req.json());
  return c.json({ ok: true });
});

live.delete('/jams/:id', (c) => {
  getJam(c.req.param('id'));
  endJam(c.req.param('id'), c.get('user').id);
  return c.json({ ok: true });
});

live.onError((err, c) => {
  if (err instanceof JamError) return c.json({ error: err.message }, err.status as 400 | 403 | 404 | 409);
  throw err;
});
