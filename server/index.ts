import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { HTTPException } from 'hono/http-exception';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ADMIN_EMAIL, PORT, PUBLIC_ORIGIN, PUBLIC_URL, STATIC_DIR } from './config.ts';
import { userCount } from './auth.ts';
import { auth, me } from './routes/auth.ts';
import { library } from './routes/library.ts';
import { admin, invites } from './routes/admin.ts';
import { mixes } from './routes/mixes.ts';
import { jplayers } from './routes/jplayers.ts';
import { live } from './routes/live.ts';
import { JamError } from './jams.ts';
import { JPlayerError } from './jplayers.ts';
import { PlexError } from './sources/plex.ts';
import { settings } from './settings.ts';
import { oidcProviders } from './oidc.ts';
import './db.ts';

const app = new Hono();

// GET for probes; HEAD too (curl -I), which otherwise answered 500.
app.on(['GET', 'HEAD'], '/healthz', (c) => (c.req.method === 'HEAD' ? c.body(null, 200, { 'Content-Type': 'text/plain' }) : c.text('ok\n')));

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
});

// API writes must come from Roam itself (cookies are SameSite=Lax; this closes the rest).
app.use('/api/*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin');
    if (origin && origin !== PUBLIC_ORIGIN) throw new HTTPException(403, { message: 'Cross-site request blocked.' });
    if (!c.req.header('content-type')?.includes('application/json') && c.req.method !== 'DELETE') {
      throw new HTTPException(415, { message: 'Send JSON.' });
    }
  }
  await next();
  if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
});

app.route('/api/auth', auth);
app.route('/api/me', me);
app.route('/api/admin', admin);
app.route('/api/invites', invites);
app.route('/api/mixes', mixes);
app.route('/api/jplayers', jplayers);
app.route('/api/live', live);
app.route('/api', library);
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  if (err instanceof PlexError) return c.json({ error: err.message }, err.status as 400 | 404 | 502);
  if (err instanceof JamError) return c.json({ error: err.message }, err.status as 400 | 403 | 404 | 409);
  if (err instanceof JPlayerError) return c.json({ error: err.message }, err.status as 400 | 404 | 409 | 502);
  if (err instanceof SyntaxError) return c.json({ error: 'Invalid JSON.' }, 400);
  if ((err as Error).name === 'AbortError') return c.body(null, 499 as 400);
  console.error(err);
  return c.json({ error: 'Something went wrong on the server.' }, 500);
});

// The web app (built by Vite). Hashed assets are cached forever, the rest revalidates.
if (existsSync(STATIC_DIR)) {
  const indexHtml = readFileSync(join(STATIC_DIR, 'index.html'), 'utf8');
  // The site name from the admin page goes into the page title right away.
  const page = () => indexHtml.replace('<title>Roam</title>', `<title>${escapeHtml(settings().branding.name)}</title>`);
  app.use('/assets/*', serveStatic({ root: STATIC_DIR, onFound: (_p, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }));
  app.get('/assets/*', (c) => c.text('Not found', 404));
  app.use('*', serveStatic({ root: STATIC_DIR, onFound: (_p, c) => c.header('Cache-Control', 'no-cache') }));
  app.get('*', (c) => {
    c.header('Cache-Control', 'no-cache');
    return c.html(page());
  });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}

serve({ fetch: app.fetch, port: PORT, hostname: '0.0.0.0' }, () => {
  const s = settings();
  console.log(`Roam listening on :${PORT} (public URL ${PUBLIC_URL})`);
  console.log(`Music server: ${s.plex.url ? `Plex at ${s.plex.url}` : 'not set up yet (admin page)'}`);
  console.log(`Sign-in providers: ${oidcProviders().map((p) => p.id).join(', ') || 'none (password only)'}`);
  if (!userCount()) {
    console.log(
      ADMIN_EMAIL
        ? `No users yet: register at ${PUBLIC_URL}/register with ${ADMIN_EMAIL} to become admin.`
        : 'No users yet and ADMIN_EMAIL is not set, so nobody can register. Set ADMIN_EMAIL.',
    );
  }
});
