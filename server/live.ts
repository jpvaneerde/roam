// Listening together.
//
// - Live channel: every open Roam app keeps a Server-Sent Events connection (/api/live). The server
//   pushes "state" (who's playing what, the jams you can see) whenever it changes.
// - Presence: apps report what they play. People see each other according to their own choice
//   (Settings → "Who sees what I play"): nobody, people at home when both are at home, or everyone.
//   "At home" = the address the app connects from is in the admin's home networks.
// - Jams: a shared queue that plays on the host's player (this device, a JPlayer or a Chromecast).
//   The host's app is in charge: it plays and reports the queue; members' wishes (add, play next,
//   skip, remove) are sent to the host's app as commands, which applies them and reports back.

import type { SSEStreamingApi } from 'hono/streaming';
import { randomUUID } from 'node:crypto';
import { all, db, get, run, now } from './db.ts';
import { parsePrefs } from './prefs.ts';
import { settings } from './settings.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS jams (
    id         TEXT PRIMARY KEY,
    host_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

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

export interface JamState {
  queue: LiveTrack[];
  index: number;
  position: number;
  playing: boolean;
  output: string;
  at: number;
}

export interface Jam {
  id: string;
  name: string;
  hostId: string;
  hostName: string;
  hostDevice: string;
  createdAt: number;
  /** Who can see it and join: people at home, or everyone with an account. */
  visibility: 'home' | 'everyone';
  /** Members may skip and remove songs others added (adding is always allowed). */
  membersCanSkip: boolean;
  members: { id: string; name: string }[];
  state: JamState;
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
const jams = new Map<string, Jam>();
let nextClient = 1;

// Jams survive a restart of the server.
for (const row of all<{ data: string }>('SELECT data FROM jams')) {
  try {
    const j = JSON.parse(row.data) as Jam;
    jams.set(j.id, j);
  } catch {
    /* ignore a broken row */
  }
}

function saveJam(j: Jam) {
  run('INSERT OR REPLACE INTO jams (id, host_id, data, updated_at) VALUES (?, ?, ?, ?)', j.id, j.hostId, JSON.stringify(j), now());
}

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

function viewerHome(userId: string, home: boolean) {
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

function jamOf(userId: string) {
  return [...jams.values()].find((j) => j.hostId === userId || j.members.some((m) => m.id === userId)) ?? null;
}

function jamView(j: Jam, viewer: string) {
  const hostOnline = [...clients.values()].some((c) => c.userId === j.hostId && c.deviceId === j.hostDevice);
  return {
    id: j.id,
    name: j.name,
    host: { id: j.hostId, name: j.hostName },
    visibility: j.visibility,
    membersCanSkip: j.membersCanSkip,
    members: j.members,
    role: j.hostId === viewer ? 'host' : j.members.some((m) => m.id === viewer) ? 'member' : 'none',
    hostDevice: j.hostDevice,
    hostOnline,
    state: { ...j.state, age: Date.now() - j.state.at },
  };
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
  const visibleJams = [...jams.values()].filter((j) => canSeeJam(c.userId, atHome, j)).map((j) => jamView(j, c.userId));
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
      const key = JSON.stringify({ ...s, people: s.people.map((p) => ({ ...p, age: 0 })), jams: s.jams.map((j) => ({ ...j, state: { ...j.state, age: 0 } })) });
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

/** Send something to every open app of one user (or one device of theirs). */
function sendTo(userId: string, deviceId: string | null, event: string, data: unknown) {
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

/* ---------- jams ---------- */

export class JamError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function getJam(id: string) {
  const j = jams.get(id);
  if (!j) throw new JamError('This jam has ended.', 404);
  return j;
}

export function startJam(user: { id: string; name: string }, deviceId: string, o: { name?: string; visibility?: string; membersCanSkip?: boolean; state?: unknown }) {
  const existing = jamOf(user.id);
  if (existing?.hostId === user.id) endJam(existing.id, user.id);
  else if (existing) leaveJam(existing.id, user.id);
  const j: Jam = {
    id: randomUUID().slice(0, 8),
    name: String(o.name ?? '').trim().slice(0, 50) || `${user.name.split(' ')[0]}'s jam`,
    hostId: user.id,
    hostName: user.name,
    hostDevice: deviceId,
    createdAt: Date.now(),
    visibility: o.visibility === 'everyone' ? 'everyone' : 'home',
    membersCanSkip: o.membersCanSkip !== false,
    members: [],
    state: { queue: [], index: -1, position: 0, playing: false, output: '', at: Date.now() },
  };
  jams.set(j.id, j);
  if (o.state) setJamState(j.id, user.id, deviceId, o.state);
  saveJam(j);
  refresh(0);
  return j;
}

export function setJamState(id: string, userId: string, deviceId: string, s: unknown) {
  const j = getJam(id);
  if (j.hostId !== userId) throw new JamError('Only the host can do that.', 403);
  const x = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  j.hostDevice = deviceId;
  const queue = (Array.isArray(x.queue) ? x.queue : []).slice(0, 1000).map(cleanTrack).filter((t): t is LiveTrack => !!t);
  j.state = {
    queue,
    index: Math.max(-1, Math.min(queue.length - 1, Math.floor(Number(x.index) || 0))),
    position: Math.max(0, Number(x.position) || 0),
    playing: !!x.playing,
    output: String(x.output ?? '').slice(0, 60),
    at: Date.now(),
  };
  saveJam(j);
  refresh();
}

export function joinJam(id: string, user: { id: string; name: string }, atHome: boolean) {
  const j = getJam(id);
  if (!canSeeJam(user.id, atHome, j)) throw new JamError('This jam is only for people at home.', 403);
  if (j.hostId === user.id) return j;
  const other = jamOf(user.id);
  if (other && other.id !== j.id) {
    if (other.hostId === user.id) throw new JamError('End your own jam first.', 409);
    leaveJam(other.id, user.id);
  }
  if (!j.members.some((m) => m.id === user.id)) j.members.push({ id: user.id, name: user.name });
  saveJam(j);
  refresh(0);
  return j;
}

export function leaveJam(id: string, userId: string) {
  const j = jams.get(id);
  if (!j) return;
  j.members = j.members.filter((m) => m.id !== userId);
  saveJam(j);
  refresh(0);
}

export function endJam(id: string, userId: string) {
  const j = getJam(id);
  if (j.hostId !== userId && userInfo(userId).role !== 'admin') throw new JamError('Only the host can end the jam.', 403);
  jams.delete(id);
  run('DELETE FROM jams WHERE id = ?', id);
  for (const m of j.members) sendTo(m.id, null, 'jam-ended', { id, name: j.name, by: j.hostName });
  refresh(0);
}

export type JamCommand =
  | { type: 'add'; tracks: LiveTrack[]; where: 'next' | 'end'; by: { id: string; name: string } }
  | { type: 'skip'; by: { id: string; name: string } }
  | { type: 'remove'; index: number; trackId: string; by: { id: string; name: string } }
  | { type: 'play'; by: { id: string; name: string } }
  | { type: 'pause'; by: { id: string; name: string } };

/** A member's wish, sent to the host's app (which plays and owns the queue). */
export function command(id: string, user: { id: string; name: string }, cmd: Record<string, unknown>) {
  const j = getJam(id);
  const isHost = j.hostId === user.id;
  if (!isHost && !j.members.some((m) => m.id === user.id)) throw new JamError('Join the jam first.', 403);
  const by = { id: user.id, name: user.name };
  let c: JamCommand;
  switch (cmd.type) {
    case 'add': {
      const tracks = (Array.isArray(cmd.tracks) ? cmd.tracks : []).slice(0, 200).map(cleanTrack).filter((t): t is LiveTrack => !!t);
      if (!tracks.length) throw new JamError('Nothing to add.');
      c = { type: 'add', tracks: tracks.map((t) => ({ ...t, by })), where: cmd.where === 'next' ? 'next' : 'end', by };
      break;
    }
    case 'skip':
    case 'play':
    case 'pause':
      if (!isHost && !j.membersCanSkip) throw new JamError('Only the host can do that in this jam.', 403);
      c = { type: cmd.type, by };
      break;
    case 'remove': {
      const index = Math.floor(Number(cmd.index));
      const t = j.state.queue[index];
      if (!t || t.id !== cmd.trackId) throw new JamError('That song has moved: try again.', 409);
      if (!isHost && !j.membersCanSkip && t.by?.id !== user.id) throw new JamError('You can only remove songs you added.', 403);
      c = { type: 'remove', index, trackId: t.id, by };
      break;
    }
    default:
      throw new JamError('Unknown action.');
  }
  if (!sendTo(j.hostId, j.hostDevice, 'jam-command', { jam: j.id, ...c })) {
    throw new JamError(`${j.hostName}'s app isn't open right now, so the jam is on hold.`, 409);
  }
}

/** Members left alone for a long time: end jams whose host has been gone a day. */
setInterval(() => {
  for (const j of jams.values()) {
    const hostOnline = [...clients.values()].some((c) => c.userId === j.hostId);
    if (!hostOnline && Date.now() - j.state.at > 24 * 3600_000) {
      jams.delete(j.id);
      run('DELETE FROM jams WHERE id = ?', j.id);
      refresh();
    }
  }
}, 10 * 60_000).unref();
