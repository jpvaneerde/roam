import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { canInvite, endAllSessions, newInviteCode, normalizeInviteCode, requireAdmin, requireUser, type Env, type Invite } from '../auth.ts';
import { all, get, now, run } from '../db.ts';
import { INVITE_DAYS, PUBLIC_URL, googleProvider, microsoftProvider } from '../config.ts';
import { checkDiscovery, redirectUri } from '../oidc.ts';
import { listPlayers } from '../jplayers.ts';
import { refresh as refreshLive } from '../live.ts';
import { adminView, settings, updateSettings } from '../settings.ts';
import { checkPin, createPin, listServers, PlexSource } from '../sources/plex.ts';
import { forgetLibraries } from './library.ts';
import { transcodesRunning } from '../stream.ts';

const bad = (msg: string, status: 400 | 403 | 404 | 409 = 400) => new HTTPException(status, { message: msg });

/* ---------- site settings ---------- */

export const admin = new Hono<Env>();
admin.use(requireAdmin);

admin.get('/settings', (c) => c.json({ settings: adminView(), transcodes: transcodesRunning() }));

admin.patch('/settings', async (c) => {
  try {
    const next = updateSettings(await c.req.json());
    forgetLibraries();
    refreshLive(); // the home networks may have changed
    return c.json({ settings: adminView(next) });
  } catch (e) {
    throw bad((e as Error).message);
  }
});

/** Check a Plex address and token (the form's values, or the saved ones) and list its music libraries. */
admin.post('/plex/test', async (c) => {
  const b = await c.req.json<{ url?: string; token?: string }>();
  const s = settings();
  const url = (b.url || s.plex.url).trim().replace(/\/+$/, '');
  const token = b.token || s.plex.token;
  if (!url || !token) throw bad('Enter the Plex address and a token first (or sign in with Plex).');
  const plex = new PlexSource(url, token, s.plex.clientId, s.branding.name);
  try {
    const server = await plex.test();
    const libraries = await plex.libraries();
    return c.json({ ok: true, server, libraries });
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message });
  }
});

// Sign in with Plex: a PIN the admin approves on plex.tv; then pick a server and address.
const pins = new Map<number, { at: number; servers?: Awaited<ReturnType<typeof listServers>> }>();

admin.post('/plex/pin', async (c) => {
  const s = settings();
  const pin = await createPin(s.plex.clientId, s.branding.name);
  pins.set(pin.id, { at: Date.now() });
  for (const [id, p] of pins) if (Date.now() - p.at > 30 * 60_000) pins.delete(id);
  return c.json(pin);
});

admin.get('/plex/pin/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const entry = pins.get(id);
  if (!entry) throw bad('That sign-in has expired. Start again.', 404);
  if (!entry.servers) {
    const s = settings();
    const token = await checkPin(s.plex.clientId, s.branding.name, id);
    if (!token) return c.json({ done: false });
    entry.servers = await listServers(s.plex.clientId, s.branding.name, token);
  }
  // Tokens stay here; the page only sees names and addresses.
  return c.json({
    done: true,
    servers: entry.servers.map((sv, i) => ({ index: i, name: sv.name, owned: sv.owned, connections: sv.connections })),
  });
});

admin.post('/plex/pin/:id/use', async (c) => {
  const entry = pins.get(Number(c.req.param('id')));
  const b = await c.req.json<{ server?: number; url?: string }>();
  const server = entry?.servers?.[Number(b.server)];
  if (!server) throw bad('Pick a server first.');
  const url = String(b.url ?? '').trim();
  if (!/^https?:\/\//.test(url)) throw bad('Pick or type the address Roam should use to reach Plex.');
  const next = updateSettings({ plex: { url, token: server.token } });
  pins.delete(Number(c.req.param('id')));
  forgetLibraries();
  return c.json({ settings: adminView(next) });
});

/* ---------- JPlayers ---------- */

/** Ask a hub (the form's address, or the saved one) which players it knows. */
admin.post('/jplayer/test', async (c) => {
  const b = await c.req.json<{ hubUrl?: string }>();
  const hub = (b.hubUrl || settings().jplayer.hubUrl).trim().replace(/\/+$/, '');
  if (!hub) throw bad('Enter the hub address first.');
  try {
    const players = await listPlayers(true, hub);
    return c.json({ ok: true, players: players.map((p) => ({ name: p.name, room: p.room, online: p.online })) });
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message });
  }
});

/* ---------- single sign-on ---------- */

/** Where each provider must send people back to (register these with Google / Entra). */
admin.get('/oidc/info', (c) =>
  c.json({
    redirect: {
      google: redirectUri(googleProvider('', '')),
      microsoft: redirectUri(microsoftProvider('', '', 'common')),
    },
    origin: PUBLIC_URL,
  }),
);

/** Check the provider can be reached with these settings (the form's, or the saved ones). */
admin.post('/oidc/test', async (c) => {
  const b = await c.req.json<{ id?: string; tenant?: string; clientId?: string }>();
  const o = settings().oidc;
  if (b.id !== 'google' && b.id !== 'microsoft') throw bad('Unknown provider.');
  const p = b.id === 'google' ? googleProvider(b.clientId || o.google.clientId, '') : microsoftProvider(b.clientId || o.microsoft.clientId, '', (b.tenant || o.microsoft.tenant).trim());
  try {
    const d = await checkDiscovery(p);
    return c.json({ ok: true, issuer: d.issuer });
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message });
  }
});

/* ---------- people ---------- */

admin.get('/users', (c) =>
  c.json({
    users: all<Record<string, unknown>>(
      `SELECT u.id, u.email, u.name, u.role, u.disabled, u.created_at AS createdAt, u.last_login_at AS lastLoginAt,
              (u.password_hash IS NOT NULL) AS hasPassword, i.name AS invitedBy,
              (SELECT COUNT(*) FROM plays p WHERE p.user_id = u.id) AS plays,
              (SELECT MAX(played_at) FROM plays p WHERE p.user_id = u.id) AS lastPlayAt
       FROM users u LEFT JOIN users i ON i.id = u.invited_by ORDER BY u.created_at`,
    ),
  }),
);

admin.patch('/users/:id', async (c) => {
  const id = c.req.param('id');
  const me = c.get('user');
  const b = await c.req.json<{ role?: string; disabled?: boolean }>();
  if (!get('SELECT 1 FROM users WHERE id = ?', id)) throw bad('No such person.', 404);
  if (id === me.id && (b.role === 'user' || b.disabled)) throw bad("You can't take away your own admin rights or turn yourself off.");
  if (b.role !== undefined) {
    if (!['user', 'admin'].includes(b.role)) throw bad('Unknown role.');
    run('UPDATE users SET role = ? WHERE id = ?', b.role, id);
  }
  if (b.disabled !== undefined) {
    run('UPDATE users SET disabled = ? WHERE id = ?', b.disabled ? 1 : 0, id);
    if (b.disabled) endAllSessions(id);
  }
  return c.json({ ok: true });
});

admin.delete('/users/:id', (c) => {
  const id = c.req.param('id');
  if (id === c.get('user').id) throw bad("You can't delete yourself.");
  run('DELETE FROM users WHERE id = ?', id);
  return c.json({ ok: true });
});

/* ---------- invites ---------- */

export const invites = new Hono<Env>();
invites.use(requireUser);

function view(inv: Invite & { used_by_name?: string | null; created_by_name?: string | null }) {
  const status = inv.revoked ? 'withdrawn' : inv.used_by ? 'used' : inv.expires_at < now() ? 'expired' : 'open';
  return {
    code: inv.code,
    link: `${PUBLIC_URL}/register?invite=${inv.code}`,
    email: inv.email,
    note: inv.note,
    createdAt: inv.created_at,
    expiresAt: inv.expires_at,
    usedAt: inv.used_at,
    usedBy: inv.used_by_name ?? null,
    createdBy: inv.created_by_name ?? null,
    status,
  };
}

invites.get('/', (c) => {
  const u = c.get('user');
  const everyone = u.role === 'admin' && c.req.query('all') === '1';
  const rows = all<Invite & { used_by_name: string | null; created_by_name: string | null }>(
    `SELECT i.*, u.name AS used_by_name, cb.name AS created_by_name FROM invites i
     LEFT JOIN users u ON u.id = i.used_by LEFT JOIN users cb ON cb.id = i.created_by
     ${everyone ? '' : 'WHERE i.created_by = ?'} ORDER BY i.created_at DESC LIMIT 200`,
    ...(everyone ? [] : [u.id]),
  );
  return c.json({ invites: rows.map(view), canInvite: canInvite(u) });
});

invites.post('/', async (c) => {
  const u = c.get('user');
  if (!canInvite(u)) throw bad('Only admins can invite people here.', 403);
  const b = await c.req.json<{ email?: string; note?: string }>();
  const email = b.email ? String(b.email).trim().slice(0, 254) : null;
  const code = newInviteCode();
  run(
    'INSERT INTO invites (code, created_by, email, note, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    code,
    u.id,
    email,
    b.note ? String(b.note).slice(0, 100) : null,
    now(),
    now() + INVITE_DAYS * 86_400_000,
  );
  return c.json({ invite: view(get<Invite>('SELECT * FROM invites WHERE code = ?', code)!) });
});

invites.delete('/:code', (c) => {
  const u = c.get('user');
  const code = normalizeInviteCode(c.req.param('code'));
  const inv = get<Invite>('SELECT * FROM invites WHERE code = ?', code);
  if (!inv || (inv.created_by !== u.id && u.role !== 'admin')) throw bad('No such invite.', 404);
  run('UPDATE invites SET revoked = 1 WHERE code = ?', code);
  return c.json({ ok: true });
});
