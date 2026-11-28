// JPlayers (github.com/jpvaneerde/jplayer): the Raspberry Pi players in the house. They play from
// the same Plex library, so Roam hands them a list of Plex track keys and acts as their remote.
// The hub lists them (its /api/devices); Roam then talks to each player's own API (port 8080).
// Players are on the home network: Roam's server reaches them, browsers outside the house don't.

import { settings } from './settings.ts';

export interface JPlayer {
  id: string;
  name: string;
  room: string;
  online: boolean;
  base: string;
  /** What it does now, from the hub. */
  source: string | null;
  playing: boolean;
  title: string | null;
  artist: string | null;
}

export class JPlayerError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

let cache: { at: number; hub: string; players: JPlayer[] } | null = null;

/** The players the hub knows about. */
export async function listPlayers(fresh = false, hubUrl = settings().jplayer.hubUrl): Promise<JPlayer[]> {
  if (!hubUrl) return [];
  if (!fresh && cache && cache.hub === hubUrl && Date.now() - cache.at < 10_000) return cache.players;
  let res: Response;
  try {
    res = await fetch(`${hubUrl}/api/devices`, { signal: AbortSignal.timeout(6000) });
  } catch (e) {
    throw new JPlayerError(`Can't reach the JPlayer hub at ${hubUrl} (${(e as Error).message}).`);
  }
  if (!res.ok) throw new JPlayerError(`The JPlayer hub answered ${res.status}.`);
  const body = (await res.json()) as { devices?: Record<string, any>[] };
  const players = (body.devices ?? [])
    .filter((d) => d.kind === 'player' && d.address)
    .map((d) => ({
      id: String(d.id),
      name: String(d.name ?? 'JPlayer'),
      room: String(d.room ?? ''),
      online: d.online !== false && d.state !== null,
      base: `http://${d.address}:${d.port ?? 8080}`,
      source: d.state?.source ?? null,
      playing: !!d.state?.playing,
      title: d.state?.title ?? null,
      artist: d.state?.artist ?? null,
    }));
  cache = { at: Date.now(), hub: hubUrl, players };
  return players;
}

async function player(id: string): Promise<JPlayer> {
  const p = (await listPlayers()).find((x) => x.id === id) ?? (await listPlayers(true)).find((x) => x.id === id);
  if (!p) throw new JPlayerError('That JPlayer is gone (not on the hub any more).', 404);
  return p;
}

async function call<T>(id: string, method: string, path: string, body?: unknown): Promise<T> {
  const p = await player(id);
  let res: Response;
  try {
    res = await fetch(`${p.base}/api/v1${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new JPlayerError(`Can't reach ${p.name} (${(e as Error).message}).`);
  }
  const data = (await res.json().catch(() => ({}))) as { detail?: unknown };
  if (res.status === 404 && path.startsWith('/plex/play-keys')) {
    throw new JPlayerError(`${p.name} needs an update to play from Roam (jplayer with /plex/play-keys).`, 409);
  }
  if (!res.ok) throw new JPlayerError(`${p.name}: ${typeof data.detail === 'string' ? data.detail : `answered ${res.status}`}`, res.status === 409 ? 409 : 502);
  return data as T;
}

/** Play these Plex tracks, starting at `index`. */
export function playKeys(id: string, keys: string[], index: number) {
  return call(id, 'POST', '/plex/play-keys', { keys, index });
}

export function appendKeys(id: string, keys: string[]) {
  return call<{ length: number }>(id, 'POST', '/plex/queue/append', { keys });
}

export async function control(id: string, action: string, value?: number) {
  if (action === 'seek') return call(id, 'POST', '/player/seek', { position: Math.max(0, value ?? 0) });
  if (action === 'jump') return call(id, 'POST', `/plex/queue/${Math.max(0, Math.floor(value ?? 0))}`);
  if (action === 'volume') return call(id, 'PUT', '/volume', { volume: Math.round(Math.min(100, Math.max(0, value ?? 0))) });
  if (!['play', 'pause', 'toggle', 'stop', 'next', 'previous'].includes(action)) throw new JPlayerError('Unknown action.', 400);
  return call(id, 'POST', `/player/${action}`);
}

/** What a player does now, in Roam's terms. */
export async function state(id: string) {
  const st = await call<Record<string, any>>(id, 'GET', '/status');
  const np = st.now_playing ?? {};
  return {
    source: (st.active as string | null) ?? null,
    state: (np.state as string) ?? 'stopped',
    key: (np.extra?.key as string | undefined) ?? null,
    title: (np.title as string) ?? '',
    artist: (np.artist as string) ?? '',
    position: Number(np.position ?? 0),
    duration: Number(np.duration ?? 0),
    queueIndex: np.queue_index ?? null,
    queueLength: np.queue_length ?? null,
    volume: typeof st.volume === 'number' ? st.volume : null,
    volumeAvailable: !!st.volume_available,
  };
}
