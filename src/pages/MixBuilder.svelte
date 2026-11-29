<script lang="ts">
  // Make or edit a mix: a few choices on the left, the songs it picks on the right (live).
  import { onMount, untrack } from 'svelte';
  import { api, qs, time, DEFAULT_RULES, type Artist, type FilterOptions, type Mix, type MixRules, type Track } from '../lib/server';
  import { router } from '../lib/router.svelte';
  import { session } from '../lib/session.svelte';
  import { libraries } from '../lib/library.svelte';
  import { player } from '../lib/player.svelte';
  import { toast } from '../lib/toast.svelte';
  import { filterOptions } from '../lib/filters';
  import { describe, lengthLabel, presetRules, PRESETS } from '../lib/mixes';
  import ChipPicker from '../lib/ui/ChipPicker.svelte';
  import TrackList from '../lib/ui/TrackList.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  let { id = null }: { id?: string | null } = $props();

  const preset = PRESETS.find((p) => p.id === router.query.get('preset'));
  let rules = $state<MixRules>(presetRules(preset?.id ?? null));
  let name = $state(preset?.name ?? '');
  let mix = $state<Mix | null>(null);
  let tracks = $state<Track[]>([]);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let opts = $state<{ track: FilterOptions; album: FilterOptions } | null>(null);
  let more = $state(false);
  let seq = 0;
  let timer: number | undefined;

  // Artist search
  let find = $state('');
  let found = $state<Artist[]>([]);
  let findTimer: number | undefined;

  onMount(async () => {
    if (id) {
      try {
        const all = (await api.get<{ mixes: Mix[] }>('/mixes')).mixes;
        mix = all.find((m) => m.id === id) ?? null;
        if (!mix) error = 'This mix no longer exists.';
        else {
          rules = { ...DEFAULT_RULES, ...mix.rules };
          name = mix.name;
        }
      } catch (e) {
        error = (e as Error).message;
      }
    }
  });

  $effect(() => {
    const lib = libraries.current;
    if (!lib) return;
    untrack(() =>
      Promise.all([filterOptions('track', lib), filterOptions('album', lib)])
        .then(([track, album]) => (opts = { track, album }))
        .catch(() => {}),
    );
  });

  // Pick songs whenever a choice changes (a moment after the last change).
  $effect(() => {
    const snapshot = JSON.stringify(rules);
    const lib = libraries.current;
    if (!lib || (id && !mix)) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => untrack(() => generate(snapshot)), 350);
  });

  const ready = $derived(
    (rules.start === 'artists' && rules.artists.length > 0) ||
      (rules.start === 'genres' && rules.genres.length > 0) ||
      (rules.start === 'moods' && rules.moods.length > 0) ||
      ['favourites', 'surprise', 'track', 'album'].includes(rules.start),
  );

  async function generate(snapshot = JSON.stringify(rules)) {
    if (!ready) {
      tracks = [];
      return;
    }
    const my = ++seq;
    busy = true;
    try {
      const r = await api.post<{ tracks: Track[] }>('/mixes/generate', { rules: JSON.parse(snapshot), lib: libraries.current });
      if (my === seq) {
        tracks = r.tracks;
        error = null;
      }
    } catch (e) {
      if (my === seq) error = (e as Error).message;
    } finally {
      if (my === seq) busy = false;
    }
  }

  function onFind() {
    clearTimeout(findTimer);
    findTimer = window.setTimeout(async () => {
      const q = find.trim();
      if (q.length < 2) return (found = []);
      const r = await api.get<{ artists: Artist[] }>(`/search${qs({ q, lib: libraries.current })}`).catch(() => ({ artists: [] }));
      found = r.artists.filter((a) => !rules.artists.some((x) => x.id === a.id)).slice(0, 8);
    }, 250);
  }

  function addArtist(a: Artist) {
    rules.artists = [...rules.artists, { id: a.id, name: a.name }].slice(0, 10);
    find = '';
    found = [];
  }

  async function save() {
    const body = { name: name.trim() || 'My mix', rules: $state.snapshot(rules), covers: [...new Set(tracks.map((t) => t.thumb).filter(Boolean))].slice(0, 4) };
    try {
      if (mix) {
        mix = (await api.put<{ mix: Mix }>(`/mixes/${mix.id}`, body)).mix;
        toast.show('Mix saved');
      } else {
        const m = (await api.post<{ mix: Mix }>('/mixes', body)).mix;
        toast.show(`Saved “${m.name}”`);
        router.go(`/mix/${m.id}`, true);
      }
    } catch (e) {
      toast.show((e as Error).message, 'error');
    }
  }

  async function remove() {
    if (!mix || !confirm(`Delete the mix “${mix.name}”?`)) return;
    await api.del(`/mixes/${mix.id}`);
    router.go('/mixes', true);
  }

  async function toPlex() {
    try {
      await api.post('/mixes/to-plex', { name: name.trim() || 'Roam mix', trackIds: tracks.map((t) => t.id) });
      toast.show('Saved as a playlist in Plex');
    } catch (e) {
      toast.show((e as Error).message, 'error');
    }
  }

  async function radio() {
    try {
      await player.startRadio({ label: `${name.trim() || 'Mix'} radio`, rules: { ...$state.snapshot(rules), perArtist: rules.perArtist } });
      toast.show('Radio started: it keeps going as long as you listen');
    } catch (e) {
      toast.show((e as Error).message, 'error');
    }
  }

  const total = $derived(tracks.reduce((s, t) => s + t.duration, 0));
  const startChoices: { id: MixRules['start']; label: string }[] = [
    { id: 'artists', label: 'Artists' },
    { id: 'genres', label: 'Genres' },
    { id: 'moods', label: 'Moods' },
    { id: 'favourites', label: 'Favourites' },
    { id: 'surprise', label: 'Anything' },
  ];
  const adventures = [
    { id: 'familiar', label: 'Familiar', blurb: 'Mostly what you started from, songs you play' },
    { id: 'mix', label: 'Mix it up', blurb: 'Half familiar, half similar artists' },
    { id: 'discover', label: 'Discover', blurb: "Mostly similar artists and songs you haven't played" },
  ] as const;
</script>

<div class="page-head">
  <div class="title">
    <input class="name" bind:value={name} placeholder="Name your mix" maxlength="60" aria-label="Mix name" />
    <p class="muted summary">{describe(rules)}</p>
  </div>
</div>

{#if error && !tracks.length}<p class="notice error">{error}</p>{/if}

<div class="layout">
  <section class="choices card">
    <div class="q">
      <span class="lbl">1 · Start from</span>
      <div class="seg wrap">
        {#each startChoices as s (s.id)}<button class:on={rules.start === s.id} onclick={() => (rules.start = s.id)}>{s.label}</button>{/each}
      </div>
      {#if rules.start === 'artists'}
        <div class="artists">
          {#each rules.artists as a (a.id)}
            <button class="achip" onclick={() => (rules.artists = rules.artists.filter((x) => x.id !== a.id))} aria-label="Remove {a.name}">{a.name} <Icon name="close" size="0.9em" /></button>
          {/each}
        </div>
        {#if rules.artists.length < 10}
          <div class="finder">
            <input bind:value={find} oninput={onFind} placeholder="Add an artist…" aria-label="Add an artist" />
            {#if found.length}
              <div class="found card">
                {#each found as a (a.id)}<button onclick={() => addArtist(a)}>{a.name}</button>{/each}
              </div>
            {/if}
          </div>
        {/if}
      {:else if rules.start === 'genres'}
        <ChipPicker options={opts?.album.genre ?? []} selected={rules.genres} onchange={(v) => (rules.genres = v)} />
      {:else if rules.start === 'moods'}
        <ChipPicker options={[...new Set([...(opts?.track.mood ?? []), ...(opts?.album.mood ?? [])])].sort()} selected={rules.moods} onchange={(v) => (rules.moods = v)} />
      {:else if rules.start === 'track' || rules.start === 'album'}
        <p class="muted small">Started from a {rules.start === 'track' ? 'song' : 'album'}.</p>
      {/if}
    </div>

    <div class="q">
      <span class="lbl">2 · How adventurous?</span>
      <div class="seg">
        {#each adventures as a (a.id)}<button class:on={rules.adventure === a.id} onclick={() => (rules.adventure = a.id)}>{a.label}</button>{/each}
      </div>
      <small class="muted">{adventures.find((a) => a.id === rules.adventure)?.blurb}</small>
    </div>

    <div class="q">
      <span class="lbl">3 · Era</span>
      <ChipPicker options={(opts?.album.decade ?? []).map(String)} selected={rules.decades.map(String)} format={(d) => `${d}s`} onchange={(v) => (rules.decades = v.map(Number))} />
      <small class="muted">{rules.decades.length ? '' : 'Any time. Pick decades to narrow it down.'}</small>
    </div>

    <div class="q">
      <span class="lbl">4 · Length</span>
      <div class="seg">
        {#each [30, 60, 120, 240] as m (m)}<button class:on={rules.minutes === m} onclick={() => (rules.minutes = m)}>{lengthLabel(m)}</button>{/each}
      </div>
    </div>

    <button class="btn ghost small more" onclick={() => (more = !more)} aria-expanded={more}><Icon name={more ? 'up' : 'down'} /> More options</button>
    {#if more}
      <div class="q">
        <span class="lbl">Same artist at most</span>
        <div class="seg">
          {#each [[1, 'Once'], [2, '2×'], [3, '3×'], [5, '5×'], [0, 'No limit']] as [n, l] (n)}<button class:on={rules.perArtist === n} onclick={() => (rules.perArtist = Number(n))}>{l}</button>{/each}
        </div>
      </div>
      <div class="q">
        <span class="lbl">Leave out songs I played in the last</span>
        <div class="seg">
          {#each [[0, "Don't"], [1, 'Day'], [7, 'Week'], [30, 'Month']] as [n, l] (n)}<button class:on={rules.skipRecentDays === n} onclick={() => (rules.skipRecentDays = Number(n))}>{l}</button>{/each}
        </div>
      </div>
      <div class="q">
        <span class="lbl">Order</span>
        <div class="seg">
          <button class:on={rules.order === 'shuffle'} onclick={() => (rules.order = 'shuffle')}>Shuffled</button>
          <button class:on={rules.order === 'oldest'} onclick={() => (rules.order = 'oldest')}>Oldest first</button>
          <button class:on={rules.order === 'newest'} onclick={() => (rules.order = 'newest')}>Newest first</button>
        </div>
      </div>
      <label class="check"><input type="checkbox" bind:checked={rules.favouritesOnly} /><span>Only songs rated 4★ or more</span></label>
    {/if}
  </section>

  <section class="preview">
    <div class="actions">
      <button class="btn primary" onclick={() => player.playList(tracks)} disabled={!tracks.length}><Icon name="play" /> Play</button>
      <button class="btn" onclick={radio} disabled={!ready} title="Keeps adding songs like these, forever"><Icon name="radio" /> Radio</button>
      <button class="btn" onclick={() => generate()} disabled={!ready || busy} title="Pick again"><Icon name="refresh" /> New picks</button>
      <button class="btn" onclick={save} disabled={!ready}><Icon name="bookmark" /> {mix ? 'Save changes' : 'Save mix'}</button>
      {#if session.isAdmin}<button class="btn ghost" onclick={toPlex} disabled={!tracks.length} title="Save these songs as a playlist in Plex (your account), e.g. for Plexamp">To Plex</button>{/if}
      {#if mix}<button class="btn ghost danger" onclick={remove} aria-label="Delete this mix" title="Delete this mix"><Icon name="trash" /></button>{/if}
    </div>
    <p class="muted meta">
      {#if !ready}
        {rules.start === 'artists' ? 'Add an artist to start.' : rules.start === 'genres' ? 'Pick a genre to start.' : 'Pick a mood to start.'}
      {:else if busy && !tracks.length}
        Picking songs…
      {:else}
        {tracks.length} songs · {time(total)}{busy ? ' · picking again…' : ''}
      {/if}
    </p>
    {#if ready && !busy && !tracks.length}<p class="empty">Nothing matches. Try fewer limits or another era.</p>{/if}
    <div class:dim={busy}><TrackList {tracks} mode="mixed" /></div>
  </section>
</div>

<style>
  .title {
    flex: 1;
    min-width: 0;
  }
  .name {
    font-size: clamp(1.6rem, 3vw, 2.2rem) !important;
    font-weight: 800;
    letter-spacing: -0.02em;
    background: transparent !important;
    border: 1px solid transparent !important;
    padding: 0.1em 0.2em !important;
    margin-left: -0.2em;
  }
  .name:hover,
  .name:focus {
    border-color: var(--line) !important;
  }
  .summary {
    margin: 0.35rem 0 0;
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(300px, 400px) minmax(0, 1fr);
    gap: 1.5rem;
    align-items: start;
  }
  .choices {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    position: sticky;
    top: 76px;
  }
  .q {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .lbl {
    font-size: 0.8rem;
    font-weight: 800;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .seg.wrap {
    flex-wrap: wrap;
  }
  .artists {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .achip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.85rem;
    font-weight: 700;
    padding: 0.3em 0.6em 0.3em 0.8em;
    border-radius: 999px;
    background: var(--accent);
    color: var(--accent-ink);
  }
  .finder {
    position: relative;
  }
  .found {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    z-index: 10;
    padding: 0.3rem;
    display: flex;
    flex-direction: column;
    background: var(--bg-2);
  }
  .found button {
    text-align: left;
    padding: 0.5em 0.7em;
    border-radius: 8px;
    font-weight: 600;
  }
  .found button:hover {
    background: var(--card-hover);
  }
  .more {
    align-self: flex-start;
    padding-left: 0;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .meta {
    margin: 0.75rem 0;
    font-size: 0.9rem;
  }
  .dim {
    opacity: 0.55;
    transition: opacity 0.2s;
  }
  .danger {
    color: var(--danger);
  }
  @media (max-width: 900px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }
    .choices {
      position: static;
    }
  }
</style>
