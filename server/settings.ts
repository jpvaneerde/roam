// Site-wide settings, edited on the admin page and stored in the database.
// Every value has a default here; what is stored only overrides it. New settings in later
// versions therefore just appear with their default.

import { randomUUID } from 'node:crypto';
import { all, run } from './db.ts';
import { PLEX_TOKEN, PLEX_URL } from './config.ts';

export const THEMES = ['dark', 'light', 'retro', 'auto'] as const;
export const FORMATS = ['mp3', 'aac', 'opus'] as const;
export const QUALITIES = ['low', 'medium', 'high', 'original'] as const;
export type Quality = (typeof QUALITIES)[number];

export const DEFAULTS = {
  branding: {
    /** Shown in the logo and the browser tab. */
    name: 'Roam',
    /** The plain part before the accent-coloured part of the logo, e.g. "J" + "Roam". */
    prefix: 'J',
    tagline: 'Your own music library, anywhere.',
    /** Theme for people who haven't picked one. */
    defaultTheme: 'dark' as (typeof THEMES)[number],
    /** Accent colour (#rrggbb) for everyone who hasn't picked one; empty = the theme's own. */
    accent: '',
  },
  plex: {
    url: '',
    token: '',
    /** Music libraries (section keys) to show; empty = every music library. */
    libraries: [] as string[],
    /** Tell Plex what was played, so play counts and "recently played" in Plex stay right. */
    scrobble: true,
    /** How Roam identifies itself to Plex (made once). */
    clientId: '',
  },
  streaming: {
    /** Lossless/original files may be streamed as they are. */
    allowOriginal: true,
    /** Quality for people who haven't picked one. */
    defaultQuality: 'high' as Quality,
    /** Format of transcoded streams. */
    format: 'mp3' as (typeof FORMATS)[number],
    /** Bitrates (kbps) for the transcoded qualities. */
    bitrates: { low: 96, medium: 160, high: 320 },
    /** People may download the original files. */
    allowDownload: false,
  },
  access: {
    /** Anyone may invite others (otherwise only admins). */
    usersCanInvite: true,
  },
  /** Listening together: who's playing what, listen along, and jams. */
  social: {
    enabled: true,
    /** Addresses that count as "at home" (comma-separated IPv4 ranges). Includes the Back To Home VPN. */
    homeNetworks: '192.168.0.0/16',
  },
  /** Your JPlayer speakers (github.com/jpvaneerde/jplayer): Roam finds them through the hub. */
  jplayer: {
    /** The JPlayer hub, e.g. https://home.jplay.cloud or http://192.168.1.x:8090 ('' = off). */
    hubUrl: '',
    /** Who may play on them: only admins, or everyone with an account. */
    who: 'admins' as 'admins' | 'everyone',
  },
  /** Single sign-on. Environment variables (OIDC_GOOGLE_…, OIDC_MICROSOFT_…) win over these. */
  oidc: {
    google: { enabled: false, clientId: '', clientSecret: '' },
    microsoft: {
      enabled: false,
      clientId: '',
      clientSecret: '',
      /** common = any Microsoft account, organizations = work/school, consumers = personal, or a tenant id / domain. */
      tenant: 'common',
    },
  },
  features: {
    search: true,
    recentlyPlayed: true,
    /** The spinning record on the now-playing screen (each user can still turn it off). */
    turntable: true,
    /** Lyrics on the now-playing screen (from Plex: sidecar .lrc/.txt files, embedded, or Plex's own). */
    lyrics: true,
    /** The Songs and Genres pages and the filter panel. */
    browseSongs: true,
    genres: true,
    /** Mixes (playlists made from a few choices) and radio (endless mixes). */
    mixes: true,
    /** Casting to Chromecast / Google speakers (Chrome) and AirPlay (Safari). */
    cast: true,
  },
  lyrics: {
    /** Look lyrics up at LRCLIB (lrclib.net) when Plex has none. Sends artist, title, album and length there. */
    lrclib: false,
  },
};

export type Settings = typeof DEFAULTS;

/** Keep only known keys with the right type; anything else falls back to the default. */
export function clean<T>(def: T, input: unknown): T {
  if (Array.isArray(def)) return (Array.isArray(input) ? input.filter((x) => typeof x === 'string').slice(0, 50) : def) as T;
  if (def && typeof def === 'object') {
    const src = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(def)) out[k] = clean(v, src[k]);
    return out as T;
  }
  if (typeof def === 'number') return (typeof input === 'number' && Number.isFinite(input) ? input : def) as T;
  if (typeof def === 'boolean') return (typeof input === 'boolean' ? input : def) as T;
  if (typeof def === 'string') return (typeof input === 'string' ? input.slice(0, 500) : def) as T;
  return def;
}

function validate(s: Settings): Settings {
  if (!THEMES.includes(s.branding.defaultTheme)) s.branding.defaultTheme = 'dark';
  if (s.branding.accent && !/^#[0-9a-f]{6}$/i.test(s.branding.accent)) s.branding.accent = '';
  s.branding.name = s.branding.name.trim().slice(0, 24) || DEFAULTS.branding.name;
  s.branding.prefix = s.branding.prefix.trim().slice(0, 8);
  s.branding.tagline = s.branding.tagline.trim().slice(0, 120);
  if (!FORMATS.includes(s.streaming.format)) s.streaming.format = 'mp3';
  if (!QUALITIES.includes(s.streaming.defaultQuality)) s.streaming.defaultQuality = 'high';
  if (s.streaming.defaultQuality === 'original' && !s.streaming.allowOriginal) s.streaming.defaultQuality = 'high';
  for (const q of ['low', 'medium', 'high'] as const) {
    s.streaming.bitrates[q] = Math.round(Math.min(512, Math.max(32, s.streaming.bitrates[q])));
  }
  s.plex.url = s.plex.url.trim().replace(/\/+$/, '');
  if (s.plex.url && !/^https?:\/\/[^\s/]+/i.test(s.plex.url)) throw new Error('The Plex address must start with http:// or https://');
  s.plex.token = s.plex.token.trim();
  s.social.homeNetworks = s.social.homeNetworks
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((r) => {
      if (!/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(r)) throw new Error(`"${r}" isn't an address range like 192.168.1.0/24.`);
      return r;
    })
    .join(', ');
  s.jplayer.hubUrl = s.jplayer.hubUrl.trim().replace(/\/+$/, '');
  if (s.jplayer.hubUrl && !/^https?:\/\/[^\s/]+/i.test(s.jplayer.hubUrl)) throw new Error('The hub address must start with http:// or https://');
  if (!['admins', 'everyone'].includes(s.jplayer.who)) s.jplayer.who = 'admins';
  for (const p of [s.oidc.google, s.oidc.microsoft]) {
    p.clientId = p.clientId.trim();
    p.clientSecret = p.clientSecret.trim();
  }
  const tenant = s.oidc.microsoft.tenant.trim() || 'common';
  if (!/^(common|organizations|consumers|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9.-]+\.[a-z]{2,})$/i.test(tenant)) {
    throw new Error('The Microsoft tenant must be common, organizations, consumers, a tenant ID or a domain like contoso.onmicrosoft.com.');
  }
  s.oidc.microsoft.tenant = tenant;
  return s;
}

let cache: Settings | null = null;

export function settings(): Settings {
  if (cache) return cache;
  const stored: Record<string, unknown> = {};
  for (const row of all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
    try {
      stored[row.key] = JSON.parse(row.value);
    } catch {
      /* ignore a broken value: its default is used */
    }
  }
  const s = validate(clean(DEFAULTS, stored));
  // Environment presets win (handy for GitOps: token in a Kubernetes secret).
  if (PLEX_URL) s.plex.url = PLEX_URL;
  if (PLEX_TOKEN) s.plex.token = PLEX_TOKEN;
  if (!s.plex.clientId) {
    s.plex.clientId = `roam-${randomUUID()}`;
    run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'plex', JSON.stringify({ ...(stored.plex as object), clientId: s.plex.clientId }));
  }
  cache = s;
  return s;
}

/** Merge a (partial) change from the admin page. Returns the new settings. */
export function updateSettings(patch: Record<string, unknown>): Settings {
  const current = settings();
  const merged = structuredClone(current) as unknown as Record<string, Record<string, unknown>>;
  for (const [group, values] of Object.entries(patch)) {
    if (!(group in DEFAULTS) || !values || typeof values !== 'object') continue;
    merged[group] = { ...merged[group], ...(values as Record<string, unknown>) };
  }
  // An empty token from the form means "keep the current one".
  const plexPatch = patch.plex as { token?: string } | undefined;
  if (plexPatch && plexPatch.token === '') merged.plex.token = current.plex.token;
  // Same for the sign-in client secrets.
  const oidcPatch = patch.oidc as Record<string, { clientSecret?: string }> | undefined;
  if (oidcPatch) {
    const cur = current.oidc as unknown as Record<string, Record<string, unknown>>;
    const next = (merged.oidc ?? {}) as unknown as Record<string, Record<string, unknown>>;
    for (const id of ['google', 'microsoft']) {
      next[id] = { ...cur[id], ...(oidcPatch[id] ?? {}) };
      if (!oidcPatch[id]?.clientSecret) next[id].clientSecret = cur[id].clientSecret;
    }
    merged.oidc = next as unknown as Record<string, unknown>;
  }
  const next = validate(clean(DEFAULTS, merged));
  for (const group of Object.keys(DEFAULTS)) {
    run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', group, JSON.stringify((next as unknown as Record<string, unknown>)[group]));
  }
  cache = null;
  return settings();
}

/** Settings as admins see them: the token and client secrets are never sent back. */
export function adminView(s = settings()) {
  const env = process.env;
  return {
    ...s,
    plex: { ...s.plex, token: '', hasToken: !!s.plex.token, tokenFromEnv: !!PLEX_TOKEN, urlFromEnv: !!PLEX_URL },
    oidc: {
      google: { ...s.oidc.google, clientSecret: '', hasSecret: !!s.oidc.google.clientSecret, fromEnv: !!(env.OIDC_GOOGLE_CLIENT_ID && env.OIDC_GOOGLE_CLIENT_SECRET) },
      microsoft: { ...s.oidc.microsoft, clientSecret: '', hasSecret: !!s.oidc.microsoft.clientSecret, fromEnv: !!(env.OIDC_MICROSOFT_CLIENT_ID && env.OIDC_MICROSOFT_CLIENT_SECRET) },
    },
  };
}

/** What every visitor (even before logging in) needs to draw the app. */
export function publicView(s = settings()) {
  return {
    branding: s.branding,
    streaming: {
      allowOriginal: s.streaming.allowOriginal,
      defaultQuality: s.streaming.defaultQuality,
      bitrates: s.streaming.bitrates,
      format: s.streaming.format,
      allowDownload: s.streaming.allowDownload,
    },
    features: s.features,
    access: s.access,
    lyrics: { lrclib: s.lyrics.lrclib },
    jplayer: { on: !!s.jplayer.hubUrl, who: s.jplayer.who },
    social: { enabled: s.social.enabled },
    configured: !!(s.plex.url && s.plex.token),
  };
}
