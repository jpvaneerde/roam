// Plex Media Server as a music source. Roam talks to Plex on the LAN with the admin's token;
// browsers never see the token or Plex itself.
// API: https://plexapi.dev (unofficial docs) — JSON with "Accept: application/json".

import type {
  Album,
  AlbumSort,
  Artist,
  ArtistSort,
  Browse,
  FilterOptions,
  Filters,
  Kind,
  Library,
  Lyrics,
  MusicSource,
  Page,
  SearchResult,
  Track,
  TrackFile,
  TrackSort,
} from './types.ts';
import { parseLrc } from '../lyrics.ts';

type Meta = Record<string, any>;

const TYPE: Record<Kind, number> = { artist: 8, album: 9, track: 10 };

// Plex sort fields, ascending; descending puts ":desc" on the first field.
const ALBUM_SORT: Record<AlbumSort, string> = {
  added: 'addedAt',
  title: 'titleSort',
  artist: 'artist.titleSort,year',
  year: 'year,titleSort',
  released: 'originallyAvailableAt',
  plays: 'viewCount',
  lastPlayed: 'lastViewedAt',
  rating: 'userRating',
  random: 'random',
};
const ARTIST_SORT: Record<ArtistSort, string> = {
  name: 'titleSort',
  added: 'addedAt',
  plays: 'viewCount',
  lastPlayed: 'lastViewedAt',
  rating: 'userRating',
  random: 'random',
};
const TRACK_SORT: Record<TrackSort, string> = {
  title: 'titleSort',
  artist: 'artist.titleSort,album.titleSort,album.index,track.index',
  album: 'album.titleSort,album.index,track.index',
  year: 'album.year,album.titleSort,track.index',
  added: 'addedAt',
  plays: 'viewCount',
  lastPlayed: 'lastViewedAt',
  rating: 'userRating',
  duration: 'duration',
  random: 'random',
};

function order(sort: string, desc: boolean | undefined) {
  if (sort === 'random' || !desc) return sort;
  const [first, ...rest] = sort.split(',');
  return [`${first}:desc`, ...rest].join(',');
}

// Plex filter fields per kind. For tracks, genre/decade/year are the album's.
const FIELDS: Record<Kind, Partial<Record<keyof Filters, string>>> = {
  album: { q: 'title', artist: 'artist.title', genre: 'genre', style: 'style', mood: 'mood', label: 'studio', decade: 'decade', yearFrom: 'year', yearTo: 'year', country: 'artist.country' },
  artist: { q: 'title', genre: 'genre', style: 'style', mood: 'mood', country: 'country' },
  track: { q: 'title', artist: 'artist.title', album: 'album.title', genre: 'album.genre', style: 'album.style', mood: 'mood', decade: 'album.decade', yearFrom: 'album.year', yearTo: 'album.year', label: 'album.studio' },
};
// Where the filter panel's choices come from (/library/sections/X/<dir>?type=N).
const OPTION_DIRS: Record<Kind, Partial<Record<keyof FilterOptions, { dir: string; type: number }>>> = {
  album: { genre: { dir: 'genre', type: 9 }, style: { dir: 'style', type: 9 }, mood: { dir: 'mood', type: 9 }, label: { dir: 'studio', type: 9 }, decade: { dir: 'decade', type: 9 }, country: { dir: 'country', type: 8 } },
  artist: { genre: { dir: 'genre', type: 8 }, style: { dir: 'style', type: 8 }, mood: { dir: 'mood', type: 8 }, country: { dir: 'country', type: 8 } },
  track: { genre: { dir: 'genre', type: 9 }, style: { dir: 'style', type: 9 }, mood: { dir: 'mood', type: 10 }, label: { dir: 'studio', type: 9 }, decade: { dir: 'decade', type: 9 } },
};

export class PlexError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

export class PlexSource implements MusicSource {
  private baseUrl: string;
  private token: string;
  private clientId: string;
  private productName: string;

  constructor(baseUrl: string, token: string, clientId: string, productName = 'Roam') {
    this.baseUrl = baseUrl;
    this.token = token;
    this.clientId = clientId;
    this.productName = productName;
  }

  private get headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      'X-Plex-Token': this.token,
      'X-Plex-Client-Identifier': this.clientId,
      'X-Plex-Product': this.productName,
      'X-Plex-Version': '0.1.0',
      'X-Plex-Platform': 'Web',
      'X-Plex-Device-Name': this.productName,
    };
  }

  private async get(path: string, params: Record<string, string | number> = {}): Promise<Meta> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    let res: Response;
    try {
      res = await fetch(url, { headers: this.headers, signal: AbortSignal.timeout(15_000) });
    } catch (e) {
      throw new PlexError(`Can't reach Plex at ${this.baseUrl} (${(e as Error).message}).`);
    }
    if (res.status === 401) throw new PlexError('Plex refused the token. Sign in to Plex again on the admin page.', 502);
    if (res.status === 404) throw new PlexError('Not found in Plex.', 404);
    if (!res.ok) throw new PlexError(`Plex answered ${res.status} for ${path}.`);
    const body = (await res.json()) as { MediaContainer?: Meta };
    return body.MediaContainer ?? {};
  }

  /* ---------- mapping Plex metadata to Roam's shapes ---------- */

  private artistOf(m: Meta): Artist {
    return {
      id: String(m.ratingKey),
      name: m.title ?? 'Unknown artist',
      thumb: m.thumb ?? null,
      summary: m.summary || undefined,
      genres: (m.Genre as Meta[] | undefined)?.map((g) => g.tag),
      styles: (m.Style as Meta[] | undefined)?.map((g) => g.tag),
      similar: (m.Similar as Meta[] | undefined)?.map((g) => g.tag),
    };
  }

  private albumOf(m: Meta): Album {
    return {
      id: String(m.ratingKey),
      title: m.title ?? 'Unknown album',
      artist: m.parentTitle ?? 'Unknown artist',
      artistId: m.parentRatingKey ? String(m.parentRatingKey) : null,
      year: m.year ?? (m.originallyAvailableAt ? Number(String(m.originallyAvailableAt).slice(0, 4)) : null),
      thumb: m.thumb ?? null,
      addedAt: m.addedAt ? m.addedAt * 1000 : null,
      trackCount: m.leafCount,
      genres: (m.Genre as Meta[] | undefined)?.map((g) => g.tag),
      label: m.studio ?? null,
      summary: m.summary || undefined,
    };
  }

  private trackOf(m: Meta): Track {
    const media = (m.Media as Meta[] | undefined)?.[0];
    return {
      id: String(m.ratingKey),
      title: m.title ?? 'Unknown track',
      // originalTitle = the track's own artist on compilations
      artist: m.originalTitle || m.grandparentTitle || 'Unknown artist',
      album: m.parentTitle ?? '',
      albumId: m.parentRatingKey ? String(m.parentRatingKey) : null,
      artistId: m.grandparentRatingKey ? String(m.grandparentRatingKey) : null,
      index: m.index ?? null,
      disc: m.parentIndex ?? null,
      duration: m.duration ?? media?.duration ?? 0,
      thumb: m.parentThumb ?? m.thumb ?? m.grandparentThumb ?? null,
      codec: media?.audioCodec ?? null,
      bitrate: media?.bitrate ?? null,
      container: media?.container ?? null,
      year: m.parentYear ?? m.year ?? null,
      plays: m.viewCount ?? 0,
      rating: typeof m.userRating === 'number' ? m.userRating / 2 : null,
    };
  }

  private page<T>(mc: Meta, map: (m: Meta) => T): Page<T> {
    const items = ((mc.Metadata as Meta[] | undefined) ?? []).map(map);
    return { items, total: mc.totalSize ?? mc.size ?? items.length };
  }

  /* ---------- MusicSource ---------- */

  async test() {
    const mc = await this.get('/');
    return { name: mc.friendlyName ?? 'Plex', version: mc.version ?? '?' };
  }

  async libraries(): Promise<Library[]> {
    const mc = await this.get('/library/sections');
    return ((mc.Directory as Meta[] | undefined) ?? [])
      .filter((d) => d.type === 'artist')
      .map((d) => ({ id: String(d.key), title: d.title }));
  }

  /** name -> Plex key for each filter directory, per library (filters are sent as keys). */
  private dirCache = new Map<string, { at: number; items: { key: string; title: string }[] }>();

  private async directory(lib: string, dir: string, type: number) {
    const k = `${lib}|${dir}|${type}`;
    const hit = this.dirCache.get(k);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.items;
    let items: { key: string; title: string }[] = [];
    try {
      const mc = await this.get(`/library/sections/${enc(lib)}/${dir}`, { type });
      items = ((mc.Directory as Meta[] | undefined) ?? []).map((d) => ({ key: String(d.key), title: String(d.title) }));
    } catch {
      /* this Plex doesn't have that list: no choices */
    }
    this.dirCache.set(k, { at: Date.now(), items });
    return items;
  }

  async filterOptions(lib: string, kind: Kind): Promise<FilterOptions> {
    const out: FilterOptions = { genre: [], style: [], mood: [], label: [], country: [], decade: [] };
    await Promise.all(
      Object.entries(OPTION_DIRS[kind]).map(async ([name, src]) => {
        const items = await this.directory(lib, src!.dir, src!.type);
        if (name === 'decade') out.decade = items.map((i) => Number(i.key)).filter(Number.isFinite).sort((a, b) => b - a);
        else (out as unknown as Record<string, string[]>)[name] = items.map((i) => i.title).sort((a, b) => a.localeCompare(b));
      }),
    );
    return out;
  }

  /** Turn Roam's filters into Plex query parameters. */
  private async filterParams(lib: string, kind: Kind, f: Filters | undefined) {
    const p: Record<string, string | number> = {};
    if (!f) return p;
    const field = FIELDS[kind];
    const listParam = async (name: 'genre' | 'style' | 'mood' | 'label' | 'country') => {
      const values = f[name];
      const key = field[name];
      const src = OPTION_DIRS[kind][name] ?? OPTION_DIRS.album[name];
      if (!values?.length || !key || !src) return;
      const dir = await this.directory(lib, src.dir, src.type);
      const ids = values.map((v) => dir.find((d) => d.title.toLowerCase() === v.toLowerCase())?.key ?? v);
      p[key] = ids.join(','); // a comma means "any of these"
    };
    await Promise.all((['genre', 'style', 'mood', 'label', 'country'] as const).map(listParam));
    if (f.q && field.q) p[field.q] = f.q;
    if (f.artist && field.artist) p[field.artist] = f.artist;
    if (f.album && field.album) p[field.album] = f.album;
    if (f.decade?.length && field.decade) p[field.decade] = f.decade.join(',');
    if (f.yearFrom && field.yearFrom) p[`${field.yearFrom}>>`] = f.yearFrom; // year>>=1980
    if (f.yearTo && field.yearTo) p[`${field.yearTo}<<`] = f.yearTo; // year<<=1989
    if (f.played === 'played') p['viewCount>>'] = 1;
    if (f.played === 'unplayed') p.viewCount = 0;
    if (f.rating) p['userRating>>'] = f.rating * 2; // Plex rates 0–10
    if (f.addedDays) p['addedAt>>'] = `-${f.addedDays}d`;
    return p;
  }

  private async browse<T>(lib: string, kind: Kind, sort: string, o: Browse<string>, map: (m: Meta) => T): Promise<Page<T>> {
    const params: Record<string, string | number> = {
      type: TYPE[kind],
      sort: order(sort, o.desc),
      'X-Plex-Container-Start': o.start,
      'X-Plex-Container-Size': o.size,
      ...(await this.filterParams(lib, kind, o.filters)),
    };
    return this.page(await this.get(`/library/sections/${enc(lib)}/all`, params), map);
  }

  artists(lib: string, o: Browse<ArtistSort>) {
    return this.browse(lib, 'artist', ARTIST_SORT[o.sort] ?? ARTIST_SORT.name, o, (m) => this.artistOf(m));
  }

  albums(lib: string, o: Browse<AlbumSort>) {
    return this.browse(lib, 'album', ALBUM_SORT[o.sort] ?? ALBUM_SORT.added, o, (m) => this.albumOf(m));
  }

  tracks(lib: string, o: Browse<TrackSort>) {
    return this.browse(lib, 'track', TRACK_SORT[o.sort] ?? TRACK_SORT.title, o, (m) => this.trackOf(m));
  }

  async artist(id: string) {
    const [meta, kids] = await Promise.all([this.get(`/library/metadata/${enc(id)}`), this.get(`/library/metadata/${enc(id)}/children`)]);
    const m = (meta.Metadata as Meta[] | undefined)?.[0];
    if (!m) throw new PlexError('Artist not found.', 404);
    const albums = ((kids.Metadata as Meta[] | undefined) ?? []).map((a) => this.albumOf({ ...a, parentTitle: a.parentTitle ?? m.title, parentRatingKey: m.ratingKey }));
    albums.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    return { artist: this.artistOf(m), albums };
  }

  async album(id: string) {
    const [meta, kids] = await Promise.all([this.get(`/library/metadata/${enc(id)}`), this.get(`/library/metadata/${enc(id)}/children`)]);
    const m = (meta.Metadata as Meta[] | undefined)?.[0];
    if (!m) throw new PlexError('Album not found.', 404);
    const tracks = ((kids.Metadata as Meta[] | undefined) ?? []).map((t) => this.trackOf(t));
    return { album: this.albumOf(m), tracks };
  }

  async track(id: string) {
    const mc = await this.get(`/library/metadata/${enc(id)}`);
    const m = (mc.Metadata as Meta[] | undefined)?.[0];
    if (!m || m.type !== 'track') throw new PlexError('Track not found.', 404);
    return this.trackOf(m);
  }

  async search(lib: string, q: string): Promise<SearchResult> {
    const mc = await this.get('/hubs/search', { query: q, limit: 20, sectionId: lib, includeCollections: 0 });
    const out: SearchResult = { artists: [], albums: [], tracks: [] };
    for (const hub of (mc.Hub as Meta[] | undefined) ?? []) {
      const items = (hub.Metadata as Meta[] | undefined) ?? [];
      if (hub.type === 'artist') out.artists.push(...items.map((m) => this.artistOf(m)));
      if (hub.type === 'album') out.albums.push(...items.map((m) => this.albumOf(m)));
      if (hub.type === 'track') out.tracks.push(...items.map((m) => this.trackOf(m)));
    }
    return out;
  }

  async recentlyAdded(lib: string, size: number) {
    return (await this.albums(lib, { start: 0, size, sort: 'added', desc: true })).items;
  }

  async randomTracks(lib: string, size: number) {
    return (await this.tracks(lib, { start: 0, size, sort: 'random' })).items;
  }

  async artistTracks(artistId: string) {
    const mc = await this.get(`/library/metadata/${enc(artistId)}/allLeaves`);
    return ((mc.Metadata as Meta[] | undefined) ?? []).map((m) => this.trackOf(m));
  }

  async findArtist(lib: string, name: string) {
    const page = await this.artists(lib, { start: 0, size: 20, sort: 'name', filters: { q: name } });
    return page.items.find((a) => a.name.toLowerCase() === name.toLowerCase()) ?? null;
  }

  async savePlaylist(name: string, trackIds: string[]) {
    const root = await this.get('/');
    const machine = root.machineIdentifier;
    if (!machine) throw new PlexError("Couldn't read the Plex server's id.");
    const url = new URL(`${this.baseUrl}/playlists`);
    url.search = new URLSearchParams({
      type: 'audio',
      title: name,
      smart: '0',
      uri: `server://${machine}/com.plexapp.plugins.library/library/metadata/${trackIds.join(',')}`,
    }).toString();
    const res = await fetch(url, { method: 'POST', headers: this.headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new PlexError(`Plex didn't save the playlist (${res.status}).`);
  }

  async lyrics(trackId: string): Promise<Lyrics | null> {
    const mc = await this.get(`/library/metadata/${enc(trackId)}`);
    const m = (mc.Metadata as Meta[] | undefined)?.[0];
    const streams = ((m?.Media as Meta[] | undefined) ?? [])
      .flatMap((md) => (md.Part as Meta[] | undefined) ?? [])
      .flatMap((pt) => (pt.Stream as Meta[] | undefined) ?? [])
      .filter((st) => st.streamType === 4 && st.key);
    // Timed lyrics first.
    streams.sort((a, b) => Number(String(b.codec ?? b.format) === 'lrc') - Number(String(a.codec ?? a.format) === 'lrc'));
    for (const st of streams) {
      try {
        const res = await fetch(`${this.baseUrl}${st.key}`, { headers: { 'X-Plex-Token': this.token, 'X-Plex-Client-Identifier': this.clientId }, signal: AbortSignal.timeout(10_000) });
        if (!res.ok) continue;
        const parsed = parseLrc(await res.text(), st.provider ? `Plex (${String(st.provider).replace(/^com\.plexapp\.agents\./, '')})` : 'Plex');
        if (parsed) return parsed;
      } catch {
        /* try the next one */
      }
    }
    return null;
  }

  async file(trackId: string): Promise<TrackFile> {
    const mc = await this.get(`/library/metadata/${enc(trackId)}`);
    const m = (mc.Metadata as Meta[] | undefined)?.[0];
    const media = (m?.Media as Meta[] | undefined)?.[0];
    const part = (media?.Part as Meta[] | undefined)?.[0];
    if (!media || !part?.key) throw new PlexError('This track has no file in Plex.', 404);
    return {
      url: `${this.baseUrl}${part.key}`,
      headers: { 'X-Plex-Token': this.token, 'X-Plex-Client-Identifier': this.clientId },
      codec: media.audioCodec ?? null,
      container: part.container ?? media.container ?? null,
      bitrate: media.bitrate ?? null,
      size: part.size ?? null,
    };
  }

  async art(ref: string, size: number) {
    if (!/^\/library\/(metadata|music)\/[\w/.-]+$/.test(ref)) throw new PlexError('Not a picture.', 400);
    const url = new URL(`${this.baseUrl}/photo/:/transcode`);
    url.search = new URLSearchParams({ width: String(size), height: String(size), minSize: '1', upscale: '1', format: 'jpeg', url: ref }).toString();
    return { url: url.toString(), headers: { 'X-Plex-Token': this.token, 'X-Plex-Client-Identifier': this.clientId } };
  }

  async scrobble(trackId: string) {
    await this.get('/:/scrobble', { key: trackId, identifier: 'com.plexapp.plugins.library' }).catch((e) => console.warn('Plex scrobble failed:', e.message));
  }
}

const enc = encodeURIComponent;

/* ---------- signing in to Plex with a PIN (admin page) ---------- */

const PLEX_TV = 'https://plex.tv/api/v2';

function tvHeaders(clientId: string, product: string): Record<string, string> {
  return { Accept: 'application/json', 'X-Plex-Client-Identifier': clientId, 'X-Plex-Product': product };
}

/** Step 1: a PIN; the admin opens authUrl and approves Roam in their Plex account. */
export async function createPin(clientId: string, product: string) {
  const res = await fetch(`${PLEX_TV}/pins?strong=true`, { method: 'POST', headers: tvHeaders(clientId, product) });
  if (!res.ok) throw new PlexError(`plex.tv answered ${res.status}.`);
  const pin = (await res.json()) as { id: number; code: string };
  const authUrl =
    'https://app.plex.tv/auth#?' +
    new URLSearchParams({ clientID: clientId, code: pin.code, 'context[device][product]': product }).toString();
  return { id: pin.id, authUrl };
}

/** Step 2: poll until the PIN has a token. */
export async function checkPin(clientId: string, product: string, id: number): Promise<string | null> {
  const res = await fetch(`${PLEX_TV}/pins/${id}`, { headers: tvHeaders(clientId, product) });
  if (!res.ok) throw new PlexError(`plex.tv answered ${res.status}.`);
  const pin = (await res.json()) as { authToken: string | null };
  return pin.authToken || null;
}

/** The Plex servers this account can use, with their addresses (LAN ones first). */
export async function listServers(clientId: string, product: string, token: string) {
  const res = await fetch(`${PLEX_TV}/resources?includeHttps=1&includeRelay=0`, { headers: { ...tvHeaders(clientId, product), 'X-Plex-Token': token } });
  if (!res.ok) throw new PlexError(`plex.tv answered ${res.status}.`);
  const list = (await res.json()) as Meta[];
  return list
    .filter((r) => String(r.provides ?? '').includes('server'))
    .map((r) => ({
      name: r.name as string,
      owned: !!r.owned,
      // The server's own token (differs from the account token for shared servers).
      token: (r.accessToken as string) || token,
      connections: ((r.connections as Meta[]) ?? [])
        .filter((c) => !c.relay)
        .sort((a, b) => Number(b.local) - Number(a.local))
        .map((c) => ({ uri: c.uri as string, local: !!c.local, address: c.address as string, port: c.port as number, protocol: c.protocol as string })),
    }));
}
