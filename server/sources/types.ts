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

export type AlbumSort = 'added' | 'title' | 'artist' | 'year';
export type ArtistSort = 'name' | 'added';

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
  artists(lib: string, opts: { start: number; size: number; sort: ArtistSort; letter?: string }): Promise<Page<Artist>>;
  albums(lib: string, opts: { start: number; size: number; sort: AlbumSort; genre?: string }): Promise<Page<Album>>;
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
