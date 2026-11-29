import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import {
  checkInvite,
  clientIp,
  createUser,
  currentUser,
  endAllSessions,
  endSession,
  hashPassword,
  isBootstrapAdmin,
  limited,
  passwordProblem,
  publicUser,
  requireUser,
  startSession,
  validEmail,
  verifyPassword,
  type Env,
  type Invite,
  type User,
} from '../auth.ts';
import { all, get, now, run, tx } from '../db.ts';
import { authorizationUrl, finish, newFlow, provider, publicProviders } from '../oidc.ts';
import { ADMIN_EMAIL, SECURE_COOKIES } from '../config.ts';
import { cleanPrefs, parsePrefs } from '../prefs.ts';
import { forgetUser, refresh as refreshLive } from '../live.ts';
import { publicView } from '../settings.ts';

export const auth = new Hono<Env>();

// The sign-in must finish in the browser that started it (otherwise someone could send you a
// half-done sign-in of their own and have you logged in as them).
const FLOW_COOKIE = SECURE_COOKIES ? '__Host-roam-oidc' : 'roam-oidc';

const bad = (msg: string, status: 400 | 401 | 403 | 404 | 409 | 429 = 400) => new HTTPException(status, { message: msg });

/** Everything the app needs before logging in: branding, sign-in options, invite check. */
auth.get('/info', (c) => {
  const code = c.req.query('invite');
  let invite: { valid: boolean; message?: string; from?: string; email?: string | null } | null = null;
  if (code) {
    const r = checkInvite(code, null);
    if (typeof r === 'string') invite = { valid: false, message: r };
    else invite = { valid: true, from: get<{ name: string }>('SELECT name FROM users WHERE id = ?', r.created_by)?.name, email: r.email };
  }
  return c.json({
    site: publicView(),
    providers: publicProviders(),
    invite,
    bootstrap: !!ADMIN_EMAIL && !get('SELECT 1 FROM users WHERE role = ?', 'admin'),
  });
});

auth.post('/register', async (c) => {
  if (limited(`reg:${clientIp(c)}`, 10, 3_600_000)) throw bad('Too many attempts. Try again in an hour.', 429);
  const b = await c.req.json<{ email?: string; name?: string; password?: string; invite?: string }>();
  const email = String(b.email ?? '').trim();
  const name = String(b.name ?? '').trim().slice(0, 40);
  if (!validEmail(email)) throw bad('Enter a valid email address.');
  if (!name) throw bad('Enter your name.');
  const pwErr = passwordProblem(b.password);
  if (pwErr) throw bad(pwErr);
  if (get('SELECT 1 FROM users WHERE email = ?', email)) throw bad('There is already an account with that email. Log in instead.', 409);
  let invite: Invite | null = null;
  if (!isBootstrapAdmin(email)) {
    const r = checkInvite(b.invite, email);
    if (typeof r === 'string') throw bad(r);
    invite = r;
  }
  const hash = await hashPassword(b.password!);
  const user = tx(() => createUser({ email, name, passwordHash: hash, invite }));
  startSession(c, user.id);
  return c.json({ user: publicUser(user) });
});

auth.post('/login', async (c) => {
  const b = await c.req.json<{ email?: string; password?: string }>();
  const email = String(b.email ?? '').trim().toLowerCase();
  if (limited(`login-ip:${clientIp(c)}`, 30, 15 * 60_000) || limited(`login:${email}`, 8, 15 * 60_000)) {
    throw bad('Too many attempts. Wait 15 minutes and try again.', 429);
  }
  const user = get<User>('SELECT * FROM users WHERE email = ?', email);
  const ok = await verifyPassword(String(b.password ?? ''), user?.password_hash ?? null);
  if (!user || !ok) throw bad('Wrong email or password.', 401);
  if (user.disabled) throw bad('This account is turned off. Ask an admin.', 403);
  startSession(c, user.id);
  return c.json({ user: publicUser(user) });
});

auth.post('/logout', (c) => {
  endSession(c);
  return c.json({ ok: true });
});

/* ---------- the logged-in user ---------- */

export const me = new Hono<Env>();
me.use(requireUser);

me.get('/', (c) => {
  const u = c.get('user');
  const identities = all<{ provider: string; email: string | null }>('SELECT provider, email FROM identities WHERE user_id = ?', u.id);
  return c.json({ user: publicUser(u), identities, providers: publicProviders(), site: publicView() });
});

me.patch('/', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ name?: string; prefs?: Record<string, unknown> }>();
  if (b.name !== undefined) {
    const name = String(b.name).trim().slice(0, 40);
    if (!name) throw bad('Enter your name.');
    run('UPDATE users SET name = ? WHERE id = ?', name, u.id);
  }
  if (b.prefs !== undefined) {
    const prefs = cleanPrefs({ ...parsePrefs(u.prefs), ...b.prefs });
    run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(prefs), u.id);
    forgetUser(u.id); // "who sees what I play" takes effect right away
    refreshLive();
  }
  return c.json({ user: publicUser(get<User>('SELECT * FROM users WHERE id = ?', u.id)!) });
});

me.post('/password', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ current?: string; password?: string }>();
  if (u.password_hash && !(await verifyPassword(String(b.current ?? ''), u.password_hash))) throw bad('Your current password is wrong.', 403);
  const pwErr = passwordProblem(b.password);
  if (pwErr) throw bad(pwErr);
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(b.password!), u.id);
  endAllSessions(u.id); // log out everywhere else
  startSession(c, u.id);
  return c.json({ ok: true });
});

me.delete('/identities/:provider', (c) => {
  const u = c.get('user');
  const count = get<{ n: number }>('SELECT COUNT(*) n FROM identities WHERE user_id = ?', u.id)!.n;
  if (!u.password_hash && count <= 1) throw bad('Set a password first, or you could lock yourself out.');
  run('DELETE FROM identities WHERE user_id = ? AND provider = ?', u.id, c.req.param('provider'));
  return c.json({ ok: true });
});

/* ---------- single sign-on ---------- */

// Start: /api/auth/oidc/google/start?invite=CODE  or  ?link=1 (from settings, logged in)
auth.get('/oidc/:provider/start', async (c) => {
  const p = provider(c.req.param('provider'));
  if (!p) throw bad('Unknown sign-in provider.', 404);
  const link = c.req.query('link') === '1' ? currentUser(c) : null;
  const flow = newFlow();
  run(
    'INSERT INTO oidc_states (state, provider, verifier, nonce, invite, link_user, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    flow.state,
    p.id,
    flow.verifier,
    flow.nonce,
    c.req.query('invite') ?? null,
    link?.id ?? null,
    now(),
  );
  setCookie(c, FLOW_COOKIE, flow.state, { httpOnly: true, secure: SECURE_COOKIES, sameSite: 'Lax', path: '/', maxAge: 15 * 60 });
  try {
    return c.redirect(await authorizationUrl(p, flow));
  } catch (e) {
    console.error('OIDC start', p.id, (e as Error).message);
    const msg = `Couldn't reach ${p.label} sign-in (${(e as Error).message}). Check the settings under Admin → Sign-in.`;
    return c.redirect(`${link ? '/settings' : '/login'}?error=${encodeURIComponent(msg)}`);
  }
});

auth.get('/oidc/:provider/callback', async (c) => {
  const fail = (msg: string, to = '/login') => c.redirect(`${to}?error=${encodeURIComponent(msg)}`);
  const p = provider(c.req.param('provider'));
  const stateId = c.req.query('state') ?? '';
  const st = get<{ provider: string; verifier: string; nonce: string; invite: string | null; link_user: string | null; created_at: number }>(
    'SELECT * FROM oidc_states WHERE state = ?',
    stateId,
  );
  run('DELETE FROM oidc_states WHERE state = ?', stateId);
  const sameBrowser = !!stateId && getCookie(c, FLOW_COOKIE) === stateId;
  deleteCookie(c, FLOW_COOKIE, { path: '/', secure: SECURE_COOKIES });
  if (st && !sameBrowser) return fail('This sign-in was started in another browser. Start it again here.');
  if (!p || !st || st.provider !== p.id || st.created_at < now() - 15 * 60_000) return fail('The sign-in took too long or was interrupted. Try again.');
  if (c.req.query('error')) return fail(`${p.label} said: ${c.req.query('error_description') || c.req.query('error')}`);

  let profile;
  try {
    profile = await finish(p, c.req.query('code') ?? '', st.verifier, st.nonce);
  } catch (e) {
    console.error('OIDC', p.id, e);
    return fail((e as Error).message);
  }

  const link = (userId: string, email: string | null) =>
    run('INSERT INTO identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)', p.id, profile.subject, userId, email, now());

  const existing = get<User>(
    'SELECT u.* FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.subject = ?',
    p.id,
    profile.subject,
  );

  // Linking from the settings page.
  if (st.link_user) {
    if (existing && existing.id !== st.link_user) return fail(`That ${p.label} account is already linked to another account.`, '/settings');
    if (!existing) link(st.link_user, profile.email);
    return c.redirect('/settings?linked=' + p.id);
  }

  let user = existing;
  // Same verified email as an existing account: link it.
  if (!user && profile.email && profile.emailVerified) {
    user = get<User>('SELECT * FROM users WHERE email = ?', profile.email);
    if (user) link(user.id, profile.email);
  }

  // New person: needs an invite (or is the bootstrap admin).
  if (!user) {
    if (!profile.email) return fail(`${p.label} didn't share an email address, so no account can be made.`);
    if (get('SELECT 1 FROM users WHERE email = ?', profile.email)) {
      return fail(`There's already an account for ${profile.email}. Log in with your password, then link ${p.label} in Settings.`);
    }
    let invite: Invite | null = null;
    if (!(profile.emailVerified && isBootstrapAdmin(profile.email))) {
      if (!st.invite) return fail(`You need an invite. Open the invite link you were sent and choose ${p.label} there.`);
      const r = checkInvite(st.invite, profile.email);
      if (typeof r === 'string') return fail(r, `/register?invite=${encodeURIComponent(st.invite)}`);
      invite = r;
    }
    const email = profile.email;
    const name = (profile.name || email.split('@')[0]).slice(0, 40);
    user = tx(() => {
      const u = createUser({ email, name, passwordHash: null, invite });
      link(u.id, email);
      return u;
    });
  }

  if (user.disabled) return fail('This account is turned off. Ask an admin.');
  startSession(c, user.id);
  return c.redirect('/');
});
