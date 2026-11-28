import { settings } from '../settings.ts';
import { PlexSource } from './plex.ts';
import type { MusicSource } from './types.ts';

let cached: { key: string; source: MusicSource } | null = null;

/** The configured music source, or null while nothing is set up. */
export function source(): MusicSource | null {
  const s = settings();
  if (!s.plex.url || !s.plex.token) return null;
  const key = `${s.plex.url}|${s.plex.token}|${s.plex.clientId}|${s.branding.name}`;
  if (cached?.key !== key) cached = { key, source: new PlexSource(s.plex.url, s.plex.token, s.plex.clientId, s.branding.name) };
  return cached.source;
}

export type { MusicSource } from './types.ts';
