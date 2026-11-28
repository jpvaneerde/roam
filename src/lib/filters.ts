// Browse filters and sorting, kept in the address (?genre=Rock,Jazz&decade=1980&sort=year&dir=asc)
// so they survive a reload, work with Back, and can be saved as views or shared.

import { api, qs, type FilterOptions } from './server';

export type Kind = 'album' | 'artist' | 'track';

export interface FilterState {
  q: string;
  artist: string;
  album: string;
  genre: string[];
  style: string[];
  mood: string[];
  label: string[];
  country: string[];
  decade: number[];
  yearFrom: number | null;
  yearTo: number | null;
  played: '' | 'played' | 'unplayed';
  rating: number;
  addedDays: number;
  sort: string;
  dir: '' | 'asc' | 'desc';
}

export const LISTS = ['genre', 'style', 'mood', 'label', 'country'] as const;
export type ListField = (typeof LISTS)[number];

export const LIST_LABELS: Record<ListField, string> = { genre: 'Genre', style: 'Style', mood: 'Mood', label: 'Label', country: 'Country' };

/** Which filters each page offers. */
export const OFFERS: Record<Kind, { lists: ListField[]; artist: boolean; album: boolean; years: boolean }> = {
  album: { lists: ['genre', 'style', 'mood', 'label', 'country'], artist: true, album: false, years: true },
  artist: { lists: ['genre', 'style', 'mood', 'country'], artist: false, album: false, years: false },
  track: { lists: ['genre', 'style', 'mood', 'label'], artist: true, album: true, years: true },
};

export const SORTS: Record<Kind, { id: string; label: string }[]> = {
  album: [
    { id: 'added', label: 'Date added' },
    { id: 'title', label: 'Title' },
    { id: 'artist', label: 'Artist' },
    { id: 'year', label: 'Year' },
    { id: 'released', label: 'Release date' },
    { id: 'plays', label: 'Most played' },
    { id: 'lastPlayed', label: 'Last played' },
    { id: 'rating', label: 'Rating' },
    { id: 'random', label: 'Random' },
  ],
  artist: [
    { id: 'name', label: 'Name' },
    { id: 'added', label: 'Date added' },
    { id: 'plays', label: 'Most played' },
    { id: 'lastPlayed', label: 'Last played' },
    { id: 'rating', label: 'Rating' },
    { id: 'random', label: 'Random' },
  ],
  track: [
    { id: 'title', label: 'Title' },
    { id: 'artist', label: 'Artist' },
    { id: 'album', label: 'Album' },
    { id: 'year', label: 'Year' },
    { id: 'added', label: 'Date added' },
    { id: 'plays', label: 'Most played' },
    { id: 'lastPlayed', label: 'Last played' },
    { id: 'rating', label: 'Rating' },
    { id: 'duration', label: 'Length' },
    { id: 'random', label: 'Random' },
  ],
};

export const DESC_BY_DEFAULT = new Set(['added', 'year', 'released', 'plays', 'lastPlayed', 'rating', 'duration']);

export function isDesc(f: FilterState) {
  return f.dir ? f.dir === 'desc' : DESC_BY_DEFAULT.has(f.sort);
}

const split = (v: string | null) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
const n = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : null);

export function fromQuery(q: URLSearchParams, defaultSort: string): FilterState {
  const dir = q.get('dir');
  return {
    q: q.get('q') ?? '',
    artist: q.get('artist') ?? '',
    album: q.get('album') ?? '',
    genre: split(q.get('genre')),
    style: split(q.get('style')),
    mood: split(q.get('mood')),
    label: split(q.get('label')),
    country: split(q.get('country')),
    decade: split(q.get('decade')).map(Number).filter(Number.isFinite),
    yearFrom: n(q.get('yearFrom')),
    yearTo: n(q.get('yearTo')),
    played: q.get('played') === 'played' || q.get('played') === 'unplayed' ? (q.get('played') as 'played' | 'unplayed') : '',
    rating: n(q.get('rating')) ?? 0,
    addedDays: n(q.get('addedDays')) ?? 0,
    sort: q.get('sort') || defaultSort,
    dir: dir === 'asc' || dir === 'desc' ? dir : '',
  };
}

/** The query string for a state; the default sort is left out to keep addresses short. */
export function toQuery(f: FilterState, defaultSort: string): string {
  return qs({
    q: f.q.trim(),
    artist: f.artist.trim(),
    album: f.album.trim(),
    genre: f.genre.join(','),
    style: f.style.join(','),
    mood: f.mood.join(','),
    label: f.label.join(','),
    country: f.country.join(','),
    decade: f.decade.join(','),
    yearFrom: f.yearFrom,
    yearTo: f.yearTo,
    played: f.played,
    rating: f.rating || null,
    addedDays: f.addedDays || null,
    sort: f.sort === defaultSort ? null : f.sort,
    dir: f.dir,
  });
}

/** Number of filters in use (sorting not counted). */
export function activeCount(f: FilterState) {
  let c = 0;
  if (f.artist.trim()) c++;
  if (f.album.trim()) c++;
  for (const l of LISTS) if (f[l].length) c++;
  if (f.decade.length) c++;
  if (f.yearFrom || f.yearTo) c++;
  if (f.played) c++;
  if (f.rating) c++;
  if (f.addedDays) c++;
  return c;
}

const optionsCache = new Map<string, Promise<FilterOptions>>();

export function filterOptions(kind: Kind, lib: string): Promise<FilterOptions> {
  const key = `${kind}|${lib}`;
  if (!optionsCache.has(key)) {
    const p = api.get<FilterOptions>(`/filters${qs({ kind, lib })}`);
    p.catch(() => optionsCache.delete(key));
    optionsCache.set(key, p);
  }
  return optionsCache.get(key)!;
}

/** A stable colour for a name (genre tiles). */
export function hue(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
