// What Roam shows, independent of where the music comes from. Plex is the first source;
// another one (Navidrome/Subsonic, or Roam's own folder index) only has to implement MusicSource.

export interface Library {
  id: string;
  title: string;
}

export interface Artist {
  id: string;
  name: string;
  /** Opaque picture reference: fetch it through /api/art?p=… */
  thumb: string | null;
  summary?: string;
  genres?: string[];
  styles?: string[];
  /** Names of similar artists according to the music server's metadata. */
  similar?: string[];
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
  /** Track and disc number */
  index: number | null;
  disc: number | null;
  /** Milliseconds */
  duration: number;
  thumb: string | null;
  codec: string | null;
  /** kbps */
  bitrate: number | null;
  container: string | null;
  /** Album year */
  year?: number | null;
  /** Times played (on the music server, all clients) */
  plays?: number;
  /** 0–5 stars */
  rating?: number | null;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface SearchResult {
  artists: Artist[];
  albums: Album[];
  tracks: Track[];
}

export type Kind = 'album' | 'artist' | 'track';

export const SORTS = {
  album: ['added', 'title', 'artist', 'year', 'released', 'plays', 'lastPlayed', 'rating', 'random'],
  artist: ['name', 'added', 'plays', 'lastPlayed', 'rating', 'random'],
  track: ['title', 'artist', 'album', 'year', 'added', 'plays', 'lastPlayed', 'rating', 'duration', 'random'],
} as const;
/** Sorts that run newest/most/highest first unless asked otherwise. */
export const DESC_BY_DEFAULT = new Set(['added', 'year', 'released', 'plays', 'lastPlayed', 'rating', 'duration']);
export type AlbumSort = (typeof SORTS.album)[number];
export type ArtistSort = (typeof SORTS.artist)[number];
export type TrackSort = (typeof SORTS.track)[number];

/** Browse filters. List values (genre, style, mood, label, country) are names and match any of them. */
export interface Filters {
  /** Title contains */
  q?: string;
  /** Artist name contains (albums, tracks) */
  artist?: string;
  /** Album title contains (tracks) */
  album?: string;
  genre?: string[];
  style?: string[];
  mood?: string[];
  /** Record label (albums) */
  label?: string[];
  /** Artist country */
  country?: string[];
  /** Decades, e.g. 1980 */
  decade?: number[];
  yearFrom?: number;
  yearTo?: number;
  played?: 'played' | 'unplayed';
  /** Minimum star rating 1–5 */
  rating?: number;
  /** Added in the last N days */
  addedDays?: number;
}

/** The values a filter can take in a library (for the filter panel). */
export interface FilterOptions {
  genre: string[];
  style: string[];
  mood: string[];
  label: string[];
  country: string[];
  decade: number[];
}

export interface LyricLine {
  /** Milliseconds */
  t: number;
  text: string;
}

export interface Lyrics {
  /** Timed lines (synced) or null for plain text only. */
  lines: LyricLine[] | null;
  text: string;
  source: string;
}

export interface Browse<S> {
  start: number;
  size: number;
  sort: S;
  desc?: boolean;
  filters?: Filters;
}

/** Where a track's file can be read (server side only; never sent to browsers). */
export interface TrackFile {
  url: string;
  headers: Record<string, string>;
  codec: string | null;
  container: string | null;
  bitrate: number | null;
  size: number | null;
}

export interface MusicSource {
  /** Checks the connection; returns the server's name and version. */
  test(): Promise<{ name: string; version: string }>;
  libraries(): Promise<Library[]>;
  artists(lib: string, opts: Browse<ArtistSort>): Promise<Page<Artist>>;
  albums(lib: string, opts: Browse<AlbumSort>): Promise<Page<Album>>;
  tracks(lib: string, opts: Browse<TrackSort>): Promise<Page<Track>>;
  filterOptions(lib: string, kind: Kind): Promise<FilterOptions>;
  /** Every track of an artist. */
  artistTracks(artistId: string): Promise<Track[]>;
  /** The artist in the library with exactly this name (case-insensitive). */
  findArtist(lib: string, name: string): Promise<Artist | null>;
  /** Save a list of tracks as a playlist on the music server (the owner's account). */
  savePlaylist?(name: string, trackIds: string[]): Promise<void>;
  /** Lyrics the music server has for this track (sidecar .lrc/.txt, embedded, or its own provider). */
  lyrics(trackId: string): Promise<Lyrics | null>;
  artist(id: string): Promise<{ artist: Artist; albums: Album[] }>;
  album(id: string): Promise<{ album: Album; tracks: Track[] }>;
  track(id: string): Promise<Track>;
  search(lib: string, q: string): Promise<SearchResult>;
  /** The newest albums. */
  recentlyAdded(lib: string, size: number): Promise<Album[]>;
  /** Several tracks picked at random from the library. */
  randomTracks(lib: string, size: number): Promise<Track[]>;
  file(trackId: string): Promise<TrackFile>;
  /** A picture at about this size (square). */
  art(ref: string, size: number): Promise<{ url: string; headers: Record<string, string> }>;
  /** Tell the source the track was played. */
  scrobble(trackId: string): Promise<void>;
}
