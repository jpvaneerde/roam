// Calls to the Roam server (/api). Cookies carry the session.

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => call<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => call<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => call<T>('PATCH', path, body),
  del: <T>(path: string) => call<T>('DELETE', path),
};

/** Build a query string, leaving out empty values. */
export function qs(params: Record<string, string | number | undefined | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export type Theme = 'dark' | 'light' | 'retro' | 'auto';
export type Quality = 'low' | 'medium' | 'high' | 'original';

export interface Prefs {
  theme: '' | Theme;
  accent: string;
  density: 'comfortable' | 'compact';
  gridSize: 's' | 'm' | 'l';
  coverShape: 'square' | 'rounded' | 'record';
  startPage: 'home' | 'albums' | 'artists';
  albumSort: string;
  quality: '' | Quality;
  mobileQuality: '' | Quality;
  preload: boolean;
  rememberQueue: boolean;
  nowPlaying: 'turntable' | 'cover';
  backdrop: boolean;
  shortcuts: boolean;
  library: string;
  lyricsOpen: boolean;
  share: 'off' | 'home' | 'always';
  lyricsSize: 's' | 'm' | 'l';
  savedViews: { name: string; path: string }[];
}

export interface Site {
  branding: { name: string; prefix: string; tagline: string; defaultTheme: Theme; accent: string };
  streaming: {
    allowOriginal: boolean;
    defaultQuality: Quality;
    bitrates: { low: number; medium: number; high: number };
    format: 'mp3' | 'aac' | 'opus';
    allowDownload: boolean;
  };
  features: { search: boolean; recentlyPlayed: boolean; turntable: boolean; lyrics: boolean; browseSongs: boolean; genres: boolean; mixes: boolean; cast: boolean };
  lyrics: { lrclib: boolean };
  jplayer?: { on: boolean; who: 'admins' | 'everyone' };
  social?: { enabled: boolean };
  access: { usersCanInvite: boolean };
  configured: boolean;
}

export interface Me {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  hasPassword: boolean;
  canInvite: boolean;
  prefs: Prefs;
  createdAt: number;
}

export interface Provider {
  id: string;
  label: string;
}

export interface Library {
  id: string;
  title: string;
}

export interface Artist {
  id: string;
  name: string;
  thumb: string | null;
  summary?: string;
  genres?: string[];
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId: string | null;
  year: number | null;
  thumb: string | null;
  addedAt: number | null;
  trackCount?: number;
  genres?: string[];
  label?: string | null;
  summary?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId: string | null;
  artistId: string | null;
  index: number | null;
  disc: number | null;
  duration: number;
  thumb: string | null;
  codec: string | null;
  bitrate: number | null;
  container: string | null;
  year?: number | null;
  plays?: number;
  rating?: number | null;
  /** Why a mix or radio picked it. */
  why?: string;
  /** Who added it to a jam. */
  by?: { id: string; name: string } | null;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface PlayInfo {
  url: string;
  mode: 'direct' | 'transcode';
  quality: Quality;
  codec: string | null;
  bitrate: number | null;
  sourceCodec: string | null;
  sourceBitrate: number | null;
}

export interface InviteView {
  code: string;
  link: string;
  email: string | null;
  note: string | null;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  usedBy: string | null;
  createdBy: string | null;
  status: 'open' | 'used' | 'expired' | 'withdrawn';
}

/** A picture from the music server at about `size` CSS pixels. */
export function art(ref: string | null | undefined, size = 300): string | null {
  if (!ref) return null;
  const px = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
  return `/api/art?p=${encodeURIComponent(ref)}&s=${px}`;
}

export function time(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export interface FilterOptions {
  genre: string[];
  style: string[];
  mood: string[];
  label: string[];
  country: string[];
  decade: number[];
}

export interface Lyrics {
  lines: { t: number; text: string }[] | null;
  text: string;
  source: string;
}

export interface MixRules {
  start: 'artists' | 'track' | 'album' | 'genres' | 'moods' | 'favourites' | 'surprise';
  artists: { id: string; name: string }[];
  genres: string[];
  moods: string[];
  trackId: string;
  albumId: string;
  adventure: 'familiar' | 'mix' | 'discover';
  decades: number[];
  minutes: number;
  perArtist: number;
  skipRecentDays: number;
  order: 'shuffle' | 'oldest' | 'newest';
  favouritesOnly: boolean;
}

export const DEFAULT_RULES: MixRules = {
  start: 'surprise',
  artists: [],
  genres: [],
  moods: [],
  trackId: '',
  albumId: '',
  adventure: 'mix',
  decades: [],
  minutes: 60,
  perArtist: 3,
  skipRecentDays: 0,
  order: 'shuffle',
  favouritesOnly: false,
};

export interface Mix {
  id: string;
  name: string;
  rules: MixRules;
  covers: string[];
  updatedAt: number;
}
