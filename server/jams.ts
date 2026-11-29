// Jams, run by the server.
//
// The server owns each jam: its queue, what plays now and where in the song it is (a clock), and
// the radio that keeps it going. Everyone's wishes (add, play next, skip, remove, pause) change the
// jam here, so nothing waits for anyone's phone.
//
// Where the jam plays:
// - A JPlayer: the server drives it directly (hands it the song, queues the next one near the end,
//   watches what it plays every 2 s). Phones can be locked, closed or away: the jam keeps going.
// - The host's app (this device, or a Chromecast it casts to): the host's app plays the songs and
//   reports what plays. If it goes quiet (phone asleep), the server keeps the clock and moves on by
//   the songs' lengths, so everyone keeps seeing the right song; the app corrects it when it's back.

import { randomUUID } from 'node:crypto';
import { all, db, get, run, now } from './db.ts';
import { appendKeys, control, listPlayers, playKeys, state as jpState } from './jplayers.ts';
import { settings } from './settings.ts';
import { cleanRules, generate, type MixRules } from './mixes.ts';
import { source } from './sources/index.ts';
import { cleanTrack, hostConnected, refresh, sendTo, type LiveTrack } from './live.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS jams (
    id         TEXT PRIMARY KEY,
    host_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

export type Output = { kind: 'app' } | { kind: 'jplayer'; id: string; name: string };

export interface Jam {
  v: 2;
  id: string;
  name: string;
  hostId: string;
  hostName: string;
  /** The host's app that plays the jam (output "app"). */
  hostDevice: string;
  createdAt: number;
  visibility: 'home' | 'everyone';
  membersCanSkip: boolean;
  members: { id: string; name: string }[];
  /** Keeps the jam going with songs like what plays (null: stop at the end). */
  radio: { rules: MixRules; lib: string } | null;
  output: Output;
  /** What the host's app casts to ("Living room TV"), for others to see. */
  outputLabel: string;
  queue: LiveTrack[];
  index: number;
  playing: boolean;
  /** The clock: at `posAt` (ms) the song was at `pos` (s). */
  pos: number;
  posAt: number;
  /** Bumped when the queue changes / when someone jumps to another song / on play-pause-seek. */
  rev: number;
  jumpRev: number;
  ctlRev: number;
  /** Last word from the host's app (output "app"). */
  reportAt: number;
  /** A problem with the output, shown to everyone ("Lounge is playing something else"). */
  problem: string | null;
}

export class JamError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Who = { id: string; name: string };

const jams = new Map<string, Jam>();

for (const row of all<{ data: string }>('SELECT data FROM jams')) {
  try {
    const j = JSON.parse(row.data) as Jam;
    if (j.v === 2) jams.set(j.id, j);
    else run('DELETE FROM jams WHERE id = ?', j.id);
  } catch {
    /* ignore a broken row */
  }
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
function save(j: Jam) {
  clearTimeout(saveTimers.get(j.id));
  saveTimers.set(
    j.id,
    setTimeout(() => {
      saveTimers.delete(j.id);
      if (jams.has(j.id)) run('INSERT OR REPLACE INTO jams (id, host_id, data, updated_at) VALUES (?, ?, ?, ?)', j.id, j.hostId, JSON.stringify(j), now());
    }, 1000),
  );
}

/** Something changed: tell everyone, keep it. */
function changed(j: Jam) {
  save(j);
  refresh();
}

export function allJams() {
  return [...jams.values()];
}

export function jamOf(userId: string) {
  return allJams().find((j) => j.hostId === userId || j.members.some((m) => m.id === userId)) ?? null;
}

export function getJam(id: string) {
  const j = jams.get(id);
  if (!j) throw new JamError('This jam has ended.', 404);
  return j;
}

/* ---------- the clock ---------- */

export function position(j: Jam, t = Date.now()) {
  const cur = j.queue[j.index];
  const p = j.playing ? j.pos + (t - j.posAt) / 1000 : j.pos;
  return cur?.duration ? Math.min(p, cur.duration / 1000) : p;
}

function setClock(j: Jam, pos: number, playing = j.playing) {
  j.pos = Math.max(0, pos);
  j.posAt = Date.now();
  j.playing = playing;
}

/** Forget songs long past (a jam can run for days). */
function trim(j: Jam) {
  if (j.index > 40) {
    const drop = j.index - 20;
    j.queue.splice(0, drop);
    j.index -= drop;
  }
}

/* ---------- radio ---------- */

const refilling = new Set<string>();
async function refill(j: Jam) {
  if (!j.radio || refilling.has(j.id) || j.queue.length - j.index - 1 >= 6) return;
  const src = source();
  if (!src) return;
  refilling.add(j.id);
  try {
    const seed = j.queue[j.index] ?? j.queue[j.queue.length - 1];
    const rules = seed ? { ...j.radio.rules, start: 'track' as const, trackId: seed.id } : j.radio.rules;
    const exclude = j.queue.map((t) => t.id).slice(-300);
    let picks = await generate(src, rules, { userId: j.hostId, lib: j.radio.lib, count: 15, exclude, radio: true });
    if (picks.length < 3) picks = await generate(src, j.radio.rules, { userId: j.hostId, lib: j.radio.lib, count: 15, exclude: exclude.slice(-15), radio: true });
    if (!jams.has(j.id) || !picks.length) return;
    const add = picks.map((p) => cleanTrack({ ...p.track, why: p.why, by: null })).filter((t): t is LiveTrack => !!t);
    j.queue.push(...add);
    j.rev++;
    // Nothing was playing because the queue had run out: start again.
    if (j.index < 0 || (!j.playing && j.index >= j.queue.length - add.length - 1 && j.pos >= (j.queue[j.index]?.duration ?? 0) / 1000 - 1)) {
      await jumpTo(j, Math.max(0, j.queue.length - add.length), true);
    }
    changed(j);
  } catch (e) {
    console.warn(`Jam radio: ${(e as Error).message}`);
  } finally {
    refilling.delete(j.id);
  }
}

/* ---------- JPlayer output ---------- */

interface Device {
  /** The song we last told it to play, and the next one queued on it. */
  playing: string | null;
  appended: string | null;
  busyUntil: number;
  failures: number;
}
const devices = new Map<string, Device>();
const dev = (j: Jam) => {
  let d = devices.get(j.id);
  if (!d) devices.set(j.id, (d = { playing: null, appended: null, busyUntil: 0, failures: 0 }));
  return d;
};

async function jpStart(j: Jam, at = 0) {
  if (j.output.kind !== 'jplayer') return;
  const cur = j.queue[j.index];
  const d = dev(j);
  if (!cur) return;
  d.busyUntil = Date.now() + 5000;
  d.playing = cur.id;
  d.appended = null;
  try {
    await playKeys(j.output.id, [cur.id], 0);
    if (at > 2) {
      await new Promise((r) => setTimeout(r, 1500));
      await control(j.output.id, 'seek', at);
    }
    if (!j.playing) await control(j.output.id, 'pause');
    j.problem = null;
  } catch (e) {
    j.problem = (e as Error).message;
  }
  d.busyUntil = Date.now() + 2500;
}

/** Watch what the JPlayer plays and keep the jam going there. */
async function jpTick(j: Jam) {
  if (j.output.kind !== 'jplayer') return;
  const d = dev(j);
  if (Date.now() < d.busyUntil) return;
  let st: Awaited<ReturnType<typeof jpState>>;
  try {
    st = await jpState(j.output.id);
    d.failures = 0;
  } catch (e) {
    if (++d.failures === 3) {
      j.problem = (e as Error).message;
      changed(j);
    }
    return;
  }
  if (j.output.kind !== 'jplayer' || Date.now() < d.busyUntil) return;
  const cur = j.queue[j.index];
  const next = j.queue[j.index + 1];
  const playingThere = st.state === 'playing';

  if (!cur) return;
  if (st.source !== 'plex' || !st.key || (st.key !== cur.id && st.key !== d.appended && st.key !== d.playing)) {
    // Something else plays there now (radio, a CD, another app).
    if (j.playing && st.state !== 'stopped') {
      j.problem = `${j.output.name} is playing something else now. Press play to take it back.`;
      setClock(j, position(j), false);
      changed(j);
    } else if (j.playing && st.state === 'stopped') {
      await jpStart(j, 0); // it stopped without us: start the song again
    }
    return;
  }
  if (st.key === cur.id) {
    // Same song: follow its clock (and its play/pause, if someone used the player's own buttons).
    const was = j.playing;
    if (st.state === 'stopped' && j.playing && st.position < 1) {
      // Done, and the next one wasn't queued in time.
      if (next) await jumpTo(j, j.index + 1, true);
      else setClock(j, cur.duration / 1000, false);
      changed(j);
      return;
    }
    setClock(j, st.position, playingThere || (st.state === 'buffering' && j.playing));
    if (was !== j.playing) changed(j);
    else refresh();
    // Near the end: queue the next song on the player so it starts without a gap.
    const remaining = (st.duration || cur.duration / 1000) - st.position;
    if (next && remaining < 15 && d.appended !== next.id) {
      d.appended = next.id;
      try {
        await appendKeys(j.output.id, [next.id]);
      } catch {
        d.appended = null;
      }
    }
    return;
  }
  // It moved on to the song we queued on it.
  if (next && st.key === next.id) {
    j.index++;
    d.playing = next.id;
    d.appended = null;
    setClock(j, st.position, playingThere);
    trim(j);
    void refill(j);
    changed(j);
    return;
  }
  // It moved on to a song that's no longer next (removed, or another one was put first): correct it.
  if (next) await jumpTo(j, j.index + 1, true);
  changed(j);
}

/* ---------- moving around ---------- */

/** Play song `i` of the queue from the start, wherever the jam plays. */
async function jumpTo(j: Jam, i: number, keepPlaying: boolean) {
  if (i < 0 || i >= j.queue.length) return;
  j.index = i;
  setClock(j, 0, keepPlaying);
  j.jumpRev++;
  trim(j);
  void refill(j);
  if (j.output.kind === 'jplayer') await jpStart(j, 0);
}

/* ---------- the host's app (output "app") ---------- */

/** The host's app tells what plays. */
export function report(id: string, userId: string, deviceId: string, b: { trackId?: string; position?: number; playing?: boolean; label?: string }) {
  const j = getJam(id);
  if (j.hostId !== userId) throw new JamError('Only the host can do that.', 403);
  if (j.output.kind !== 'app') return;
  j.hostDevice = deviceId;
  j.reportAt = Date.now();
  j.outputLabel = String(b.label ?? '').slice(0, 60);
  const i = b.trackId ? j.queue.findIndex((t, k) => k >= j.index - 5 && t.id === b.trackId) : -1;
  const moved = i >= 0 && i !== j.index;
  if (i >= 0) j.index = i;
  const wasPlaying = j.playing;
  setClock(j, Number(b.position) || 0, !!b.playing);
  if (moved) {
    trim(j);
    void refill(j);
  }
  if (moved || wasPlaying !== j.playing) changed(j);
  else refresh();
}

/** Host app asleep: keep the clock going by the songs' lengths. */
function predict(j: Jam) {
  if (j.output.kind !== 'app' || !j.playing || Date.now() - j.reportAt < 8000) return;
  const cur = j.queue[j.index];
  if (!cur?.duration) return;
  const p = j.pos + (Date.now() - j.posAt) / 1000;
  const len = cur.duration / 1000;
  if (p < len + 1.5) return;
  if (j.index < j.queue.length - 1) {
    j.index++;
    j.pos = p - len;
    j.posAt = Date.now();
    trim(j);
    void refill(j);
  } else setClock(j, len, false);
  changed(j);
}

/* ---------- starting, joining, ending ---------- */

export function startJam(
  user: Who,
  deviceId: string,
  o: { name?: string; visibility?: string; membersCanSkip?: boolean; radio?: unknown; lib?: string; queue?: unknown; index?: number; position?: number; playing?: boolean; label?: string },
) {
  const existing = jamOf(user.id);
  if (existing?.hostId === user.id) endJam(existing.id, user, true);
  else if (existing) leaveJam(existing.id, user.id);
  const queue = (Array.isArray(o.queue) ? o.queue : []).slice(0, 500).map(cleanTrack).filter((t): t is LiveTrack => !!t);
  const index = queue.length ? Math.max(0, Math.min(queue.length - 1, Math.floor(Number(o.index) || 0))) : -1;
  const j: Jam = {
    v: 2,
    id: randomUUID().slice(0, 8),
    name: String(o.name ?? '').trim().slice(0, 50) || `${user.name.split(' ')[0]}'s jam`,
    hostId: user.id,
    hostName: user.name,
    hostDevice: deviceId,
    createdAt: Date.now(),
    visibility: o.visibility === 'everyone' ? 'everyone' : 'home',
    membersCanSkip: o.membersCanSkip !== false,
    members: [],
    radio: o.radio ? { rules: cleanRules(o.radio), lib: String(o.lib ?? '') } : null,
    output: { kind: 'app' },
    outputLabel: String(o.label ?? '').slice(0, 60),
    queue,
    index,
    playing: !!o.playing && index >= 0,
    pos: Math.max(0, Number(o.position) || 0),
    posAt: Date.now(),
    rev: 1,
    jumpRev: 1,
    ctlRev: 1,
    reportAt: Date.now(),
    problem: null,
  };
  jams.set(j.id, j);
  void refill(j);
  changed(j);
  return j;
}

export function joinJam(id: string, user: Who, mayJoin: boolean) {
  const j = getJam(id);
  if (j.hostId === user.id) return j;
  if (!mayJoin) throw new JamError('This jam is only for people at home.', 403);
  const other = jamOf(user.id);
  if (other && other.id !== j.id) {
    if (other.hostId === user.id) throw new JamError('End your own jam first.', 409);
    leaveJam(other.id, user.id);
  }
  if (!j.members.some((m) => m.id === user.id)) j.members.push({ id: user.id, name: user.name });
  changed(j);
  return j;
}

export function leaveJam(id: string, userId: string) {
  const j = jams.get(id);
  if (!j) return;
  j.members = j.members.filter((m) => m.id !== userId);
  changed(j);
}

export function endJam(id: string, user: Who, isAdminOrQuiet = false) {
  const j = getJam(id);
  if (j.hostId !== user.id && !isAdminOrQuiet) throw new JamError('Only the host can end the jam.', 403);
  jams.delete(id);
  devices.delete(id);
  clearTimeout(saveTimers.get(id));
  run('DELETE FROM jams WHERE id = ?', id);
  for (const m of j.members) sendTo(m.id, null, 'jam-ended', { id, name: j.name, by: j.hostName });
  refresh(0);
}

/* ---------- what people ask for ---------- */

export async function command(id: string, user: Who, cmd: Record<string, unknown>) {
  const j = getJam(id);
  const isHost = j.hostId === user.id;
  if (!isHost && !j.members.some((m) => m.id === user.id)) throw new JamError('Join the jam first.', 403);
  const by = { id: user.id, name: user.name };
  const hostOnly = () => {
    if (!isHost) throw new JamError('Only the host can do that.', 403);
  };
  const mayControl = () => {
    if (!isHost && !j.membersCanSkip) throw new JamError('Only the host can do that in this jam.', 403);
  };
  let note: string | null = null;

  switch (cmd.type) {
    case 'add': {
      const tracks = (Array.isArray(cmd.tracks) ? cmd.tracks : []).slice(0, 200).map(cleanTrack).filter((t): t is LiveTrack => !!t);
      if (!tracks.length) throw new JamError('Nothing to add.');
      const mine = tracks.map((t) => ({ ...t, by, why: null }));
      if (cmd.where === 'now') {
        mayControl();
        j.queue.splice(j.index + 1, 0, ...mine);
        j.rev++;
        await jumpTo(j, j.index + 1, true);
        note = `${user.name} is playing “${tracks[0].title}”${tracks.length > 1 ? ` and ${tracks.length - 1} more` : ''}`;
        break;
      } else if (cmd.where === 'next') {
        j.queue.splice(j.index + 1, 0, ...mine);
      } else {
        // Before the radio's picks: what people ask for comes first.
        let at = j.queue.length;
        while (at > j.index + 1 && !j.queue[at - 1].by) at--;
        j.queue.splice(at, 0, ...mine);
      }
      j.rev++;
      note = `${user.name} added “${tracks[0].title}”${tracks.length > 1 ? ` and ${tracks.length - 1} more` : ''}`;
      // Nothing playing because the queue had run out: play it.
      if (j.index < 0 || (!j.playing && j.index === j.queue.length - mine.length - 1 && position(j) >= (j.queue[j.index]?.duration ?? 0) / 1000 - 1)) {
        await jumpTo(j, j.index + 1, true);
      }
      break;
    }
    case 'remove': {
      const i = Math.floor(Number(cmd.index));
      const t = j.queue[i];
      if (!t || t.id !== cmd.trackId || i <= j.index) throw new JamError('That song has moved: try again.', 409);
      if (!isHost && !j.membersCanSkip && t.by?.id !== user.id) throw new JamError('You can only remove songs you added.', 403);
      j.queue.splice(i, 1);
      j.rev++;
      break;
    }
    case 'move': {
      hostOnly();
      const from = Math.floor(Number(cmd.from));
      const to = Math.floor(Number(cmd.to));
      if (from <= j.index || to <= j.index || !j.queue[from] || to >= j.queue.length) throw new JamError('That song has moved: try again.', 409);
      const [t] = j.queue.splice(from, 1);
      j.queue.splice(to, 0, t);
      j.rev++;
      break;
    }
    case 'skip':
      mayControl();
      if (j.index < j.queue.length - 1) await jumpTo(j, j.index + 1, true);
      else setClock(j, (j.queue[j.index]?.duration ?? 0) / 1000, false);
      if (!isHost) note = `${user.name} skipped a song`;
      break;
    case 'previous':
      mayControl();
      if (position(j) > 3 || j.index <= 0) await seekTo(j, 0);
      else await jumpTo(j, j.index - 1, true);
      break;
    case 'jump': {
      mayControl();
      const i = Math.floor(Number(cmd.index));
      if (j.queue[i]?.id !== cmd.trackId) throw new JamError('That song has moved: try again.', 409);
      await jumpTo(j, i, true);
      if (Number(cmd.position) > 0) await seekTo(j, Number(cmd.position));
      break;
    }
    case 'play':
    case 'pause':
      mayControl();
      if (cmd.type === 'play' && j.index < 0) {
        if (j.queue.length) await jumpTo(j, 0, true);
        break;
      }
      setClock(j, position(j), cmd.type === 'play');
      j.ctlRev++;
      j.problem = null;
      if (j.output.kind === 'jplayer') {
        const d = dev(j);
        const cur = j.queue[j.index];
        // Taken back after someone else used the player: hand it the song again.
        if (cmd.type === 'play' && cur && d.playing !== cur.id) await jpStart(j, j.pos);
        else await control(j.output.id, cmd.type).catch((e) => (j.problem = (e as Error).message));
        if (cmd.type === 'play' && d.playing === cur?.id) {
          // It may have been stopped or taken: make sure ours plays.
          const st = await jpState(j.output.id).catch(() => null);
          if (st && st.key !== cur.id) await jpStart(j, j.pos);
        }
      }
      if (!isHost) note = `${user.name} ${cmd.type === 'play' ? 'pressed play' : 'paused'}`;
      break;
    case 'seek':
      mayControl();
      await seekTo(j, Number(cmd.position) || 0);
      break;
    case 'replace': {
      // The host changed the queue in their own app (the jam follows the host's queue).
      hostOnly();
      const queue = (Array.isArray(cmd.queue) ? cmd.queue : []).slice(0, 500).map(cleanTrack).filter((t): t is LiveTrack => !!t);
      const index = Math.max(-1, Math.min(queue.length - 1, Math.floor(Number(cmd.index) || 0)));
      const curBefore = j.queue[j.index]?.id;
      j.queue = queue;
      j.index = index;
      j.rev++;
      if (queue[index]?.id !== curBefore) {
        j.jumpRev++;
        setClock(j, Number(cmd.position) || 0, cmd.playing !== false);
        if (j.output.kind === 'jplayer') await jpStart(j, j.pos);
      }
      void refill(j);
      break;
    }
    case 'output': {
      hostOnly();
      if (cmd.kind === 'jplayer') {
        const jp = settings().jplayer;
        const role = get<{ role: string }>('SELECT role FROM users WHERE id = ?', user.id)?.role;
        if (!jp.hubUrl) throw new JamError('No JPlayer hub is set up.', 404);
        if (jp.who === 'admins' && role !== 'admin') throw new JamError('Only admins can play on the JPlayers.', 403);
        const p = (await listPlayers()).find((x) => x.id === cmd.id);
        if (!p) throw new JamError('That JPlayer is gone.', 404);
        setClock(j, position(j));
        j.output = { kind: 'jplayer', id: p.id, name: p.name };
        j.outputLabel = p.name;
        if (typeof cmd.deviceId === 'string') j.hostDevice = cmd.deviceId.slice(0, 64); // its remote
        j.problem = null;
        devices.delete(j.id);
        await jpStart(j, j.pos);
      } else {
        if (j.output.kind === 'jplayer') await control(j.output.id, 'pause').catch(() => {});
        setClock(j, position(j));
        j.output = { kind: 'app' };
        j.outputLabel = String(cmd.label ?? '').slice(0, 60);
        j.hostDevice = String(cmd.deviceId ?? j.hostDevice);
        j.reportAt = Date.now();
        j.jumpRev++; // the host's app takes over from here
        j.problem = null;
      }
      break;
    }
    case 'settings':
      hostOnly();
      if (typeof cmd.name === 'string' && cmd.name.trim()) j.name = cmd.name.trim().slice(0, 50);
      if (cmd.visibility === 'home' || cmd.visibility === 'everyone') j.visibility = cmd.visibility;
      if (typeof cmd.membersCanSkip === 'boolean') j.membersCanSkip = cmd.membersCanSkip;
      if (cmd.radio === false) j.radio = null;
      else if (cmd.radio) j.radio = { rules: cleanRules(cmd.radio), lib: String(cmd.lib ?? j.radio?.lib ?? '') };
      void refill(j);
      break;
    default:
      throw new JamError('Unknown action.');
  }
  changed(j);
  // Tell the host (and members) what others did.
  if (note) for (const uid of [j.hostId, ...j.members.map((m) => m.id)]) if (uid !== user.id) sendTo(uid, null, 'jam-note', { id: j.id, text: note });
}

async function seekTo(j: Jam, s: number) {
  const len = (j.queue[j.index]?.duration ?? 0) / 1000;
  setClock(j, Math.min(Math.max(0, s), len ? len - 1 : s));
  j.ctlRev++;
  if (j.output.kind === 'jplayer') {
    const d = dev(j);
    d.busyUntil = Date.now() + 2500;
    await control(j.output.id, 'seek', j.pos).catch((e) => (j.problem = (e as Error).message));
  }
}

/* ---------- what everyone sees ---------- */

export function jamView(j: Jam, viewer: string) {
  const onDevice = j.output.kind === 'jplayer';
  const hostAppOnline = hostConnected(j.hostId, j.hostDevice);
  // Played songs: keep a few for "back"; the rest is the queue to come.
  const from = Math.max(0, j.index - 10);
  return {
    id: j.id,
    name: j.name,
    host: { id: j.hostId, name: j.hostName },
    visibility: j.visibility,
    membersCanSkip: j.membersCanSkip,
    members: j.members,
    role: j.hostId === viewer ? 'host' : j.members.some((m) => m.id === viewer) ? 'member' : 'none',
    hostDevice: j.hostDevice,
    /** Playing goes on without the host's app (a JPlayer), or the host's app is there. */
    hostOnline: onDevice || hostAppOnline,
    output: j.output.kind === 'jplayer' ? { kind: 'jplayer', id: j.output.id, name: j.output.name } : { kind: 'app', name: j.outputLabel },
    radio: !!j.radio,
    problem: j.problem,
    /** The host's app is quiet: what's shown is worked out from the songs' lengths. */
    estimated: j.output.kind === 'app' && j.playing && Date.now() - j.reportAt > 8000,
    state: {
      queue: j.queue.slice(from),
      offset: from,
      index: j.index - from,
      playing: j.playing,
      pos: j.pos,
      posAt: j.posAt,
      rev: j.rev,
      jumpRev: j.jumpRev,
      ctlRev: j.ctlRev,
    },
  };
}

/* ---------- keeping them going ---------- */

let ticking = false;
setInterval(async () => {
  if (ticking) return;
  ticking = true;
  try {
    for (const j of allJams()) {
      if (j.output.kind === 'jplayer') await jpTick(j);
      else predict(j);
    }
  } finally {
    ticking = false;
  }
}, 2000).unref();

// Leftover jams: nobody around for a day, or nothing played for 12 hours.
setInterval(() => {
  for (const j of allJams()) {
    const someone = [j.hostId, ...j.members.map((m) => m.id)].some((u) => hostConnected(u, null));
    const idle = Date.now() - Math.max(j.posAt, j.reportAt);
    if ((!someone && idle > 24 * 3600_000) || (!j.playing && idle > 12 * 3600_000)) {
      jams.delete(j.id);
      devices.delete(j.id);
      run('DELETE FROM jams WHERE id = ?', j.id);
      refresh();
    }
  }
}, 10 * 60_000).unref();
