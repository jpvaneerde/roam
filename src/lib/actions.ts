// Common "play this" actions used by cards, lists and menus.

import { api, qs, type Album, type Artist, type Track } from './server';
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
