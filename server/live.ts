// Listening together: the live channel and presence (jams are in jams.ts).
//
// - Live channel: every open Roam app keeps a Server-Sent Events connection (/api/live). The server
//   pushes "state" (who's playing what, the jams you can see) whenever it changes.
// - Presence: apps report what they play. People see each other according to their own choice
//   (Settings → "Who sees what I play"): nobody, people at home when both are at home, or everyone.
//   "At home" = the address the app connects from is in the admin's home networks.

import type { SSEStreamingApi } from 'hono/streaming';
import { get } from './db.ts';
import { allJams, jamOf, jamView, type Jam } from './jams.ts';
import { parsePrefs } from './prefs.ts';
import { settings } from './settings.ts';


/* ---------- home networks ---------- */

function ipToInt(ip: string): number | null {
  const m = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

export function isHome(ip: string): boolean {
  const n = ipToInt(ip);
  if (n === null) return false;
  return settings()
    .social.homeNetworks.split(/[\s,]+/)
    .filter(Boolean)
    .some((range) => {
      const [base, bits = '32'] = range.split('/');
      const b = ipToInt(base);
      const len = Number(bits);
      if (b === null || len < 0 || len > 32) return false;
      const mask = len === 0 ? 0 : (~0 << (32 - len)) >>> 0;
      return (n & mask) === (b & mask);
    });
}

/* ---------- what's sent around ---------- */

/** A track as the live channel carries it (enough to show and to play). */
export interface LiveTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId: string | null;
  artistId: string | null;
  duration: number;
  thumb: string | null;
  /** Who added it to a jam. */
  by?: { id: string; name: string } | null;
  [k: string]: unknown;
}

export function cleanTrack(t: unknown): LiveTrack | null {
  if (!t || typeof t !== 'object') return null;
  const x = t as Record<string, unknown>;
  if (typeof x.id !== 'string' || !/^\w{1,40}$/.test(x.id)) return null;
  const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.slice(0, n) : '');
  const by = x.by && typeof x.by === 'object' ? (x.by as Record<string, unknown>) : null;
  return {
    id: x.id,
    title: str(x.title),
    artist: str(x.artist),
    album: str(x.album),
    albumId: typeof x.albumId === 'string' ? x.albumId.slice(0, 40) : null,
    artistId: typeof x.artistId === 'string' ? x.artistId.slice(0, 40) : null,
    duration: typeof x.duration === 'number' ? x.duration : 0,
    thumb: typeof x.thumb === 'string' ? x.thumb.slice(0, 300) : null,
    index: typeof x.index === 'number' ? x.index : null,
    disc: typeof x.disc === 'number' ? x.disc : null,
    codec: str(x.codec, 20) || null,
    bitrate: typeof x.bitrate === 'number' ? x.bitrate : null,
    container: str(x.container, 20) || null,
    year: typeof x.year === 'number' ? x.year : null,
    why: typeof x.why === 'string' ? x.why.slice(0, 120) : null,
    by: by && typeof by.id === 'string' && typeof by.name === 'string' ? { id: by.id.slice(0, 40), name: by.name.slice(0, 40) } : null,
  };
}

interface Presence {
  userId: string;
  name: string;
  deviceId: string;
  ip: string;
  track: LiveTrack | null;
  position: number;
  playing: boolean;
  /** Where it plays: "", or e.g. "Lounge" (a JPlayer) or "Living room TV" (Chromecast). */
  output: string;
  at: number;
}

interface Client {
  id: number;
  userId: string;
  deviceId: string;
  /** Where it connects from (home is worked out from this each time: the admin can change the networks). */
  ip: string;
  stream: SSEStreamingApi;
  last: string;
}

const clients = new Map<number, Client>();
const presence = new Map<string, Presence>();
let nextClient = 1;

/* ---------- who may see what ---------- */

const prefsCache = new Map<string, { at: number; share: string; name: string; role: string }>();
function userInfo(id: string) {
  const hit = prefsCache.get(id);
  if (hit && Date.now() - hit.at < 5000) return hit;
  const u = get<{ prefs: string; name: string; role: string; disabled: number }>('SELECT prefs, name, role, disabled FROM users WHERE id = ?', id);
  const info = { at: Date.now(), share: u && !u.disabled ? parsePrefs(u.prefs).share : 'off', name: u?.name ?? '?', role: u?.role ?? 'user' };
  prefsCache.set(id, info);
  return info;
}

export function forgetUser(id: string) {
  prefsCache.delete(id);
}

const STALE = 70_000;

export function viewerHome(userId: string, home: boolean) {
  // At home when this connection, or any of the user's open apps, is at home.
  return home || [...clients.values()].some((c) => c.userId === userId && isHome(c.ip));
}

function canSeePerson(viewer: string, viewerAtHome: boolean, p: Presence) {
  if (p.userId === viewer) return false;
  const share = userInfo(p.userId).share;
  if (share === 'always') return true;
  if (share === 'home') return isHome(p.ip) && viewerAtHome;
  return false;
}

export function canSeeJam(viewer: string, viewerAtHome: boolean, j: Jam) {
  if (j.hostId === viewer || j.members.some((m) => m.id === viewer)) return true;
  return j.visibility === 'everyone' || viewerAtHome;
}

function stateFor(c: Client) {
  const atHome = viewerHome(c.userId, isHome(c.ip));
  const t = Date.now();
  // One entry per person: their most recent device that plays (or the latest one).
  const byUser = new Map<string, Presence>();
  for (const p of presence.values()) {
    if (t - p.at > STALE || !p.track) continue;
    if (!canSeePerson(c.userId, atHome, p)) continue;
    const cur = byUser.get(p.userId);
    if (!cur || (p.playing && !cur.playing) || (p.playing === cur.playing && p.at > cur.at)) byUser.set(p.userId, p);
  }
  const people = [...byUser.values()].map((p) => ({
    id: p.userId,
    name: p.name,
    track: p.track,
    position: p.position,
    playing: p.playing,
    output: p.output,
    home: isHome(p.ip),
    age: t - p.at,
    jam: (() => {
      const j = jamOf(p.userId);
      return j && canSeeJam(c.userId, atHome, j) ? { id: j.id, name: j.name } : null;
    })(),
  }));
  const visibleJams = allJams().filter((j) => canSeeJam(c.userId, atHome, j)).map((j) => jamView(j, c.userId));
  return { home: atHome, people, jams: visibleJams };
}

/* ---------- pushing ---------- */

let pending: ReturnType<typeof setTimeout> | null = null;

/** Send everyone their state, if it changed (a moment after the last change). */
export function refresh(soon = 150) {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    for (const c of clients.values()) {
      const s = stateFor(c);
      // Ages change all the time: compare without them.
      const key = JSON.stringify({ ...s, people: s.people.map((p) => ({ ...p, age: 0 })) });
      if (key === c.last) continue;
      c.last = key;
      void c.stream.writeSSE({ event: 'state', data: JSON.stringify(s) }).catch(() => {});
    }
  }, soon);
}

export function addClient(userId: string, deviceId: string, ip: string, stream: SSEStreamingApi) {
  const c: Client = { id: nextClient++, userId, deviceId, ip, stream, last: '' };
  clients.set(c.id, c);
  refresh(0);
  return () => {
    clients.delete(c.id);
    refresh(1000);
  };
}

/** Is this user's app open (on that device)? */
export function hostConnected(userId: string, deviceId: string | null) {
  return [...clients.values()].some((c) => c.userId === userId && (!deviceId || c.deviceId === deviceId));
}

/** Send something to every open app of one user (or one device of theirs). */
export function sendTo(userId: string, deviceId: string | null, event: string, data: unknown) {
  let n = 0;
  for (const c of clients.values()) {
    if (c.userId !== userId || (deviceId && c.deviceId !== deviceId)) continue;
    void c.stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => {});
    n++;
  }
  return n;
}

// Forget stale presence; keep connections alive through proxies.
setInterval(() => {
  const t = Date.now();
  let changed = false;
  for (const [k, p] of presence) if (t - p.at > STALE) (presence.delete(k), (changed = true));
  if (changed) refresh();
  for (const c of clients.values()) void c.stream.writeSSE({ event: 'ping', data: String(t) }).catch(() => {});
}, 25_000).unref();

/* ---------- presence ---------- */

export function report(userId: string, name: string, ip: string, b: { deviceId: string; track?: unknown; position?: number; playing?: boolean; output?: string }) {
  const key = `${userId}|${b.deviceId}`;
  const track = cleanTrack(b.track);
  if (!track) {
    presence.delete(key);
  } else {
    presence.set(key, {
      userId,
      name,
      deviceId: b.deviceId,
      track,
      position: Math.max(0, Number(b.position) || 0),
      playing: !!b.playing,
      output: String(b.output ?? '').slice(0, 60),
      ip,
      at: Date.now(),
    });
  }
  refresh();
}

