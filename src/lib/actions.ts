// Common "play this" actions used by cards, lists and menus.

import { api, qs, DEFAULT_RULES, type Album, type Artist, type Mix, type MixRules, type Track } from './server';
import { player } from './player.svelte';
import { libraries } from './library.svelte';
import { toast } from './toast.svelte';

export async function albumTracks(id: string): Promise<Track[]> {
  return (await api.get<{ album: Album; tracks: Track[] }>(`/albums/${encodeURIComponent(id)}`)).tracks;
}

export async function artistTracks(id: string): Promise<Track[]> {
  const { albums } = await api.get<{ artist: Artist; albums: Album[] }>(`/artists/${encodeURIComponent(id)}`);
  const lists = await Promise.all(albums.slice(0, 30).map((a) => albumTracks(a.id).catch(() => [])));
  return lists.flat();
}

async function guard(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    toast.show((e as Error).message, 'error');
  }
}

export const playAlbum = (id: string, shuffle = false) => guard(async () => player.playList(await albumTracks(id), 0, { shuffle }));
export const playArtist = (id: string, shuffle = true) => guard(async () => player.playList(await artistTracks(id), 0, { shuffle }));

export const albumNext = (a: Album) =>
  guard(async () => {
    player.playNext(await albumTracks(a.id));
    toast.show(`“${a.title}” plays next`);
  });

export const albumToQueue = (a: Album) =>
  guard(async () => {
    player.enqueue(await albumTracks(a.id));
    toast.show(`Added “${a.title}” to the queue`);
  });

export const shuffleLibrary = () =>
  guard(async () => {
    const { tracks } = await api.get<{ tracks: Track[] }>(`/random${qs({ lib: libraries.current, size: 100 })}`);
    await player.playList(tracks);
  });

/* ---------- radio ---------- */

const radio = (label: string, rules: Partial<MixRules>) =>
  guard(async () => {
    toast.show(`Starting ${label}…`);
    await player.startRadio({ label, rules: { ...DEFAULT_RULES, perArtist: 0, ...rules } });
  });

export const artistRadio = (a: { id: string; name: string }) => radio(`${a.name} radio`, { start: 'artists', artists: [{ id: a.id, name: a.name }] });
export const albumRadio = (a: Album) => radio(`${a.title} radio`, { start: 'album', albumId: a.id });
export const trackRadio = (t: Track) => radio(`${t.title} radio`, { start: 'track', trackId: t.id });
export const genreRadio = (g: string) => radio(`${g} radio`, { start: 'genres', genres: [g] });
export const moodRadio = (m: string) => radio(`${m} radio`, { start: 'moods', moods: [m] });
export const mixRadio = (m: Pick<Mix, 'name' | 'rules'>) => radio(`${m.name} radio`, { ...m.rules, perArtist: m.rules.perArtist || 0 });

/* ---------- mixes ---------- */

/** Play a saved mix: picked fresh each time. */
export const playMix = (id: string) =>
  guard(async () => {
    const r = await api.post<{ tracks: Track[] }>(`/mixes/${encodeURIComponent(id)}/generate`, { lib: libraries.current });
    if (!r.tracks.length) throw new Error('Nothing matches this mix right now.');
    await player.playList(r.tracks);
  });

/** Play a mix made from rules, without saving it. */
export const playRules = (rules: MixRules) =>
  guard(async () => {
    const r = await api.post<{ tracks: Track[] }>('/mixes/generate', { rules, lib: libraries.current });
    if (!r.tracks.length) throw new Error('Nothing matches these choices.');
    await player.playList(r.tracks);
  });
