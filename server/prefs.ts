// Each user's own look and playback settings (Settings page). Stored as JSON on the user.
// Empty strings mean "use the site default" (set by an admin).

import { clean, QUALITIES, THEMES } from './settings.ts';
import { SORTS } from './sources/types.ts';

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
  /** Default sort of the Albums page. */
  albumSort: 'added' as (typeof SORTS.album)[number],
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
  /** Open the lyrics next to the turntable whenever a track has them. */
  lyricsOpen: false,
  lyricsSize: 'm' as 's' | 'm' | 'l',
  /** Who sees what I'm playing: nobody, people at home (when I'm at home too), or everyone with an account. */
  share: 'home' as 'off' | 'home' | 'always',
  /** Filtered/sorted browse pages saved by name (shown on Home). */
  savedViews: [] as { name: string; path: string }[],
};

export type Prefs = typeof DEFAULT_PREFS;

const ONE_OF: Partial<Record<keyof Prefs, readonly string[]>> = {
  theme: ['', ...THEMES],
  density: ['comfortable', 'compact'],
  gridSize: ['s', 'm', 'l'],
  coverShape: ['square', 'rounded', 'record'],
  startPage: ['home', 'albums', 'artists'],
  albumSort: SORTS.album,
  quality: ['', ...QUALITIES],
  mobileQuality: ['', ...QUALITIES],
  nowPlaying: ['turntable', 'cover'],
  lyricsSize: ['s', 'm', 'l'],
  share: ['off', 'home', 'always'],
};

export function cleanPrefs(input: unknown): Prefs {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const p = clean({ ...DEFAULT_PREFS, savedViews: [] as string[] }, { ...raw, savedViews: [] }) as unknown as Prefs;
  // Saved views: [{ name, path }] where path is an in-app browse address.
  p.savedViews = (Array.isArray(raw.savedViews) ? raw.savedViews : [])
    .filter((v): v is { name: string; path: string } => !!v && typeof v.name === 'string' && typeof v.path === 'string')
    .filter((v) => /^\/(albums|artists|songs|genres)(\?|$)/.test(v.path))
    .slice(0, 30)
    .map((v) => ({ name: v.name.trim().slice(0, 40) || 'View', path: v.path.slice(0, 600) }));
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
