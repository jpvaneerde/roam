// Getting audio to the browser: the original file (passed through from Plex, seekable with HTTP
// ranges) or a transcode made here with ffmpeg (seeking restarts it at an offset: ?t=seconds).

import { spawn } from 'node:child_process';
import { FFMPEG, MAX_TRANSCODES } from './config.ts';
import type { Settings, Quality } from './settings.ts';
import type { TrackFile } from './sources/types.ts';

/** Codecs every current browser plays as they are. */
const BROWSER_CODECS = new Set(['mp3', 'aac', 'flac', 'opus', 'vorbis']);
const LOSSY = new Set(['mp3', 'aac', 'opus', 'vorbis']);

export type Plan = { mode: 'direct' } | { mode: 'transcode'; bitrate: number; format: Settings['streaming']['format'] };

export function plan(file: Pick<TrackFile, 'codec' | 'bitrate'>, quality: Quality, s: Settings): Plan {
  const codec = (file.codec ?? '').toLowerCase();
  const playable = BROWSER_CODECS.has(codec);
  if (quality === 'original' && s.streaming.allowOriginal && playable) return { mode: 'direct' };
  const target = quality === 'original' ? s.streaming.bitrates.high : s.streaming.bitrates[quality];
  // Already a small lossy file: sending it as it is sounds the same, costs nothing, and seeks freely.
  if (LOSSY.has(codec) && file.bitrate && file.bitrate <= target + 16) return { mode: 'direct' };
  return { mode: 'transcode', bitrate: target, format: s.streaming.format };
}

const CONTENT_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
};

export function contentType(file: Pick<TrackFile, 'container' | 'codec'>, p: Plan): string {
  if (p.mode === 'transcode') return FORMAT[p.format].type;
  return CONTENT_TYPES[(file.container ?? file.codec ?? '').toLowerCase()] ?? 'audio/mpeg';
}

/** Pass the original file through, honouring Range so the browser can seek. */
export async function direct(file: TrackFile, req: Request, download?: string): Promise<Response> {
  const headers: Record<string, string> = { ...file.headers };
  const range = req.headers.get('range');
  if (range) headers.Range = range;
  const upstream = await fetch(file.url, { headers, signal: req.signal });
  if (!upstream.ok && upstream.status !== 206) return new Response('The music server could not send this file.', { status: 502 });
  const out = new Headers();
  for (const h of ['content-length', 'content-range', 'last-modified', 'etag']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  const upstreamType = upstream.headers.get('content-type') ?? '';
  out.set('Content-Type', upstreamType && !upstreamType.includes('octet-stream') ? upstreamType : (CONTENT_TYPES[(file.container ?? '').toLowerCase()] ?? 'application/octet-stream'));
  out.set('Accept-Ranges', 'bytes');
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Cache-Control', 'private, max-age=3600');
  if (download) out.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(download)}`);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

const FORMAT = {
  mp3: { args: ['-c:a', 'libmp3lame', '-f', 'mp3'], type: 'audio/mpeg' },
  aac: { args: ['-c:a', 'aac', '-f', 'adts'], type: 'audio/aac' },
  opus: { args: ['-c:a', 'libopus', '-ar', '48000', '-f', 'ogg'], type: 'audio/ogg' },
} as const;

let running = 0;

export function transcodesRunning() {
  return running;
}

/** Transcode with ffmpeg, starting `offset` seconds in. */
export function transcode(file: TrackFile, p: Extract<Plan, { mode: 'transcode' }>, offset: number, req: Request): Response {
  if (running >= MAX_TRANSCODES) return new Response('Too many streams at once. Try again in a moment.', { status: 503, headers: { 'Retry-After': '5' } });
  const fmt = FORMAT[p.format];
  const headerLines = Object.entries(file.headers).map(([k, v]) => `${k}: ${v}\r\n`).join('');
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    ...(offset > 0 ? ['-ss', offset.toFixed(2)] : []),
    ...(headerLines ? ['-headers', headerLines] : []),
    '-i', file.url,
    '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-ac', '2',
    '-b:a', `${p.bitrate}k`,
    ...fmt.args,
    'pipe:1',
  ];
  const ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  running++;
  let done = false;
  let gone = false; // the listener left
  const stop = () => {
    gone = true;
    if (!done) {
      done = true;
      running--;
      ff.kill('SIGKILL');
    }
  };
  ff.on('exit', () => {
    if (!done) {
      done = true;
      running--;
    }
  });
  let errText = '';
  ff.stderr.on('data', (d: Buffer) => (errText = (errText + d.toString()).slice(-500)));
  ff.on('error', (e) => console.error('ffmpeg could not start:', e.message));
  req.signal.addEventListener('abort', stop);

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // The listener may be gone (skipped, closed the app) while ffmpeg still writes: then stop it,
      // never write into the closed stream (that would take the whole server down).
      ff.stdout.on('data', (chunk: Buffer) => {
        if (gone) return;
        try {
          controller.enqueue(new Uint8Array(chunk));
        } catch {
          stop();
          return;
        }
        if ((controller.desiredSize ?? 1) <= 0) ff.stdout.pause();
      });
      ff.stdout.on('end', () => {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
      ff.on('exit', (code) => {
        if (code && code !== 255 && errText) console.warn(`ffmpeg exited ${code}: ${errText.trim()}`);
      });
      ff.on('error', (e) => {
        try {
          controller.error(e);
        } catch {
          /* already closed */
        }
      });
    },
    pull() {
      ff.stdout.resume();
    },
    cancel: stop,
  });

  return new Response(body, {
    headers: {
      'Content-Type': fmt.type,
      'Cache-Control': 'no-store',
      // Seeking is done by asking again with ?t=, not with ranges.
      'Accept-Ranges': 'none',
      'Access-Control-Allow-Origin': '*',
      'X-Roam-Bitrate': String(p.bitrate),
    },
  });
}
