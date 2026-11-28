import { DEFAULT_RULES, type MixRules } from './server';

export const PRESETS: { id: string; name: string; blurb: string; rules: Partial<MixRules> }[] = [
  { id: 'surprise', name: 'Surprise me', blurb: 'Anything from your library', rules: { start: 'surprise', adventure: 'mix' } },
  { id: 'favourites', name: 'Your favourites', blurb: 'What you play and rate most', rules: { start: 'favourites', adventure: 'familiar' } },
  { id: 'new', name: 'Something new', blurb: "Songs you haven't played yet", rules: { start: 'surprise', adventure: 'discover', skipRecentDays: 30 } },
  { id: 'timemachine', name: 'Time machine', blurb: 'Two hours, oldest to newest', rules: { start: 'surprise', order: 'oldest', minutes: 120, perArtist: 2 } },
];

export function presetRules(id: string | null): MixRules {
  const p = PRESETS.find((x) => x.id === id);
  return { ...DEFAULT_RULES, ...(p?.rules ?? {}) };
}

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const orList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`);

export function lengthLabel(min: number) {
  return min < 60 ? `${min} minutes` : min === 60 ? '1 hour' : `${+(min / 60).toFixed(1)} hours`;
}

/** The rules in one plain sentence. */
export function describe(r: MixRules, seedName = ''): string {
  const what =
    r.start === 'artists' && r.artists.length
      ? `${list(r.artists.map((a) => a.name))}${r.adventure === 'familiar' ? '' : ' and similar artists'}`
      : r.start === 'genres' && r.genres.length
        ? `${orList(r.genres)}`
        : r.start === 'moods' && r.moods.length
          ? `${orList(r.moods).toLowerCase()} songs`
          : r.start === 'favourites'
            ? 'your favourites'
            : r.start === 'track'
              ? `songs like ${seedName || 'one song'}`
              : r.start === 'album'
                ? `music like ${seedName || 'one album'}`
                : 'anything in your library';
  const era = r.decades.length ? `, from the ${list([...r.decades].sort().map((d) => `${d}s`))}` : '';
  const how = { familiar: 'mostly songs you know', mix: 'a mix of known and new', discover: 'mostly songs new to you' }[r.adventure];
  const extra = [
    r.favouritesOnly ? 'only 4★ and up' : '',
    r.skipRecentDays ? `nothing you played in the last ${r.skipRecentDays === 1 ? 'day' : r.skipRecentDays === 7 ? 'week' : r.skipRecentDays === 30 ? 'month' : `${r.skipRecentDays} days`}` : '',
    r.order === 'oldest' ? 'oldest first' : r.order === 'newest' ? 'newest first' : '',
  ].filter(Boolean);
  return `About ${lengthLabel(r.minutes)} of ${what}${era}: ${how}${extra.length ? `, ${extra.join(', ')}` : ''}.`;
}
