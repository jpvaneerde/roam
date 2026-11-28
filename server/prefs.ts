// Each user's own look and playback settings (Settings page). Stored as JSON on the user.
// Empty strings mean "use the site default" (set by an admin).

import { clean, QUALITIES, THEMES } from './settings.ts';

export const DEFAULT_PREFS = {
  theme: '' as '' | (typeof THEMES)[number],
  /** #rrggbb, or '' for the site's / theme's accent. */
  accent: '',
  density: 'comfortable' as 'comfortable' | 'compact',
  /** Size of album covers in grids. */
  gridSize: 'm' as 's' | 'm' | 'l',
  /** Corner style of covers: square like CDs or round like records. */
  coverShape: 'square' as 'square' | 'rounded' | 'record',
  startPage: 'home' as 'home' | 'albums' | 'artists',
  albumSort: 'added' as 'added' | 'title' | 'artist' | 'year',
  /** Streaming quality on Wi-Fi/wired, and on mobile data ('' = site default). */
  quality: '' as '' | (typeof QUALITIES)[number],
  mobileQuality: '' as '' | (typeof QUALITIES)[number],
  /** Load the next track early so it starts without a gap. */
  preload: true,
  /** Keep the queue across devices and visits. */
  rememberQueue: true,
  /** Now playing: a turntable with the cover as the label, or just the cover. */
  nowPlaying: 'turntable' as 'turntable' | 'cover',
  /** Blurred album art behind the now-playing screen. */
  backdrop: true,
  /** Space = play/pause, arrows = seek/skip, / = search. */
  shortcuts: true,
  /** Which music library to browse when there are several ('' = all). */
  library: '',
};

export type Prefs = typeof DEFAULT_PREFS;

const ONE_OF: Partial<Record<keyof Prefs, readonly string[]>> = {
  theme: ['', ...THEMES],
  density: ['comfortable', 'compact'],
  gridSize: ['s', 'm', 'l'],
  coverShape: ['square', 'rounded', 'record'],
  startPage: ['home', 'albums', 'artists'],
  albumSort: ['added', 'title', 'artist', 'year'],
  quality: ['', ...QUALITIES],
  mobileQuality: ['', ...QUALITIES],
  nowPlaying: ['turntable', 'cover'],
};

export function cleanPrefs(input: unknown): Prefs {
  const p = clean(DEFAULT_PREFS, input);
  for (const [k, allowed] of Object.entries(ONE_OF)) {
    const key = k as keyof Prefs;
    if (!allowed!.includes(p[key] as string)) (p as Record<string, unknown>)[key] = DEFAULT_PREFS[key];
  }
  if (p.accent && !/^#[0-9a-f]{6}$/i.test(p.accent)) p.accent = '';
  return p;
}

export function parsePrefs(json: string): Prefs {
  try {
    return cleanPrefs(JSON.parse(json));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}
