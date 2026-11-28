// A fake JPlayer hub with two fake players, for developing Roam's "play on a JPlayer".
// npm run dev:mock-jplayer  →  hub on http://127.0.0.1:8090, players on :8181 (Lounge) and :8182 (Study).
// The players pretend to play: the position runs, tracks are 40 s (like the mock Plex's).

import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const PLAYERS = [
  { id: 'player-lounge', name: 'Lounge', room: 'Lounge', port: 8181 },
  { id: 'player-study', name: 'Study', room: 'Study', port: 8182 },
];

function fakePlayer(name: string, port: number) {
  let keys: string[] = [];
  let index = 0;
  let state: 'stopped' | 'playing' | 'paused' = 'stopped';
  let source: string | null = null;
  let position = 0;
  let volume = 40;
  const DURATION = 40;
  setInterval(() => {
    if (state !== 'playing') return;
    position += 1;
    if (position >= DURATION) {
      position = 0;
      if (index < keys.length - 1) index++;
      else state = 'stopped';
    }
  }, 1000);

  const app = new Hono();
  app.get('/api/v1/status', (c) =>
    c.json({
      player: name,
      active: source,
      volume,
      volume_available: true,
      now_playing: {
        state,
        title: keys[index] ? `Track ${keys[index]}` : '',
        artist: 'Mock',
        position,
        duration: DURATION,
        queue_index: keys.length ? index : null,
        queue_length: keys.length || null,
        extra: keys[index] ? { key: keys[index] } : {},
      },
    }),
  );
  app.post('/api/v1/plex/play-keys', async (c) => {
    const b = await c.req.json<{ keys: string[]; index?: number }>();
    keys = b.keys;
    index = b.index ?? 0;
    position = 0;
    state = 'playing';
    source = 'plex';
    console.log(`${name}: play ${keys.length} tracks from ${index}`);
    return c.json({ ok: true });
  });
  app.post('/api/v1/plex/queue/append', async (c) => {
    const b = await c.req.json<{ keys: string[] }>();
    keys.push(...b.keys);
    console.log(`${name}: append ${b.keys.length} (now ${keys.length})`);
    return c.json({ ok: true, length: keys.length });
  });
  app.post('/api/v1/plex/queue/:index', (c) => {
    const i = Number(c.req.param('index'));
    if (i < 0 || i >= keys.length) return c.json({ detail: 'No such queue entry' }, 404);
    index = i;
    position = 0;
    state = 'playing';
    console.log(`${name}: jump to ${i}`);
    return c.json({ ok: true });
  });
  app.post('/api/v1/player/seek', async (c) => {
    position = (await c.req.json<{ position: number }>()).position;
    return c.json({ ok: true });
  });
  app.post('/api/v1/player/:cmd', (c) => {
    const cmd = c.req.param('cmd');
    if (cmd === 'play') state = 'playing';
    if (cmd === 'pause') state = 'paused';
    if (cmd === 'toggle') state = state === 'playing' ? 'paused' : 'playing';
    if (cmd === 'stop') state = 'stopped';
    if (cmd === 'next' && index < keys.length - 1) (index++, (position = 0));
    if (cmd === 'previous') position > 3 || index === 0 ? (position = 0) : (index--, (position = 0));
    console.log(`${name}: ${cmd}`);
    return c.json({ ok: true });
  });
  app.put('/api/v1/volume', async (c) => {
    volume = (await c.req.json<{ volume: number }>()).volume;
    return c.json({ volume });
  });
  // Pretend someone switched the player to the radio.
  app.post('/test/radio', (c) => {
    source = 'radio';
    keys = [];
    return c.json({ ok: true });
  });
  serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
}

for (const p of PLAYERS) fakePlayer(p.name, p.port);

const hub = new Hono();
hub.get('/api/devices', async (c) => {
  const devices = await Promise.all(
    PLAYERS.map(async (p) => {
      const st = (await fetch(`http://127.0.0.1:${p.port}/api/v1/status`).then((r) => r.json())) as Record<string, any>;
      return {
        id: p.id, kind: 'player', name: p.name, room: p.room, address: '127.0.0.1', port: p.port, online: true,
        state: { source: st.active, playing: st.now_playing.state === 'playing', title: st.now_playing.title, artist: st.now_playing.artist },
      };
    }),
  );
  return c.json({ devices: [{ id: 'hub', kind: 'hub', name: 'JPlay hub', address: '127.0.0.1', port: 8090 }, ...devices] });
});
serve({ fetch: hub.fetch, port: 8090, hostname: '127.0.0.1' }, () => console.log('Mock JPlayer hub on http://127.0.0.1:8090 (players: Lounge :8181, Study :8182)'));
