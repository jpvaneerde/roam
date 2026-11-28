// Plex Media Server as a music source. Roam talks to Plex on the LAN with the admin's token;
// browsers never see the token or Plex itself.
// API: https://plexapi.dev (unofficial docs) — JSON with "Accept: application/json".

import type { Album, AlbumSort, Artist, ArtistSort, Library, MusicSource, Page, SearchResult, Track, TrackFile } from './types.ts';

type Meta = Record<string, any>;

const ALBUM_SORT: Record<AlbumSort, string> = {
  added: 'addedAt:desc',
  title: 'titleSort',
  artist: 'artist.titleSort,year',
  year: 'year:desc,titleSort',
};
const ARTIST_SORT: Record<ArtistSort, string> = { name: 'titleSort', added: 'addedAt:desc' };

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

  async artists(lib: string, o: { start: number; size: number; sort: ArtistSort; letter?: string }) {
    const params: Record<string, string | number> = {
      type: 8,
      sort: ARTIST_SORT[o.sort] ?? ARTIST_SORT.name,
      'X-Plex-Container-Start': o.start,
      'X-Plex-Container-Size': o.size,
    };
    if (o.letter) params['titleSort>>='] = o.letter; // jump to a letter
    return this.page(await this.get(`/library/sections/${enc(lib)}/all`, params), (m) => this.artistOf(m));
  }

  async albums(lib: string, o: { start: number; size: number; sort: AlbumSort; genre?: string }) {
    const params: Record<string, string | number> = {
      type: 9,
      sort: ALBUM_SORT[o.sort] ?? ALBUM_SORT.added,
      'X-Plex-Container-Start': o.start,
      'X-Plex-Container-Size': o.size,
    };
    if (o.genre) params.genre = o.genre;
    return this.page(await this.get(`/library/sections/${enc(lib)}/all`, params), (m) => this.albumOf(m));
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
    return (await this.albums(lib, { start: 0, size, sort: 'added' })).items;
  }

  async randomTracks(lib: string, size: number) {
    const mc = await this.get(`/library/sections/${enc(lib)}/all`, { type: 10, sort: 'random', 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': size });
    return this.page(mc, (m) => this.trackOf(m)).items;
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
