<script lang="ts">
  // Search-within, sort, and the filter panel for the Albums / Artists / Songs pages.
  import { router } from '../router.svelte';
  import { session } from '../session.svelte';
  import { libraries } from '../library.svelte';
  import { toast } from '../toast.svelte';
  import type { FilterOptions } from '../server';
  import { activeCount, filterOptions, fromQuery, isDesc, LIST_LABELS, OFFERS, SORTS, toQuery, type FilterState, type Kind, type ListField } from '../filters';
  import ChipPicker from './ChipPicker.svelte';
  import Icon from './Icon.svelte';

  let { kind, defaultSort, onsort }: { kind: Kind; defaultSort: string; onsort?: (sort: string) => void } = $props();

  const f = $derived(fromQuery(router.query, defaultSort));
  const offers = $derived(OFFERS[kind]);
  const count = $derived(activeCount(f));
  let open = $state(false);
  let options = $state<FilterOptions | null>(null);
  let text = $state(router.query.get('q') ?? '');
  let artistText = $state(router.query.get('artist') ?? '');
  let albumText = $state(router.query.get('album') ?? '');
  let timer: number | undefined;
  let saving = $state(false);
  let viewName = $state('');

  $effect(() => {
    const lib = libraries.current;
    if ((open || count) && lib) filterOptions(kind, lib).then((o) => (options = o)).catch(() => {});
  });

  function apply(patch: Partial<FilterState>) {
    const next = { ...f, ...patch };
    const path = location.pathname + toQuery(next, defaultSort);
    history.replaceState(null, '', path);
    router.query = new URLSearchParams(location.search);
  }

  function typed(field: 'q' | 'artist' | 'album', value: string) {
    clearTimeout(timer);
    timer = window.setTimeout(() => apply({ [field]: value }), 300);
  }

  function clearAll() {
    text = artistText = albumText = '';
    apply({ q: '', artist: '', album: '', genre: [], style: [], mood: [], label: [], country: [], decade: [], yearFrom: null, yearTo: null, played: '', rating: 0, addedDays: 0 });
  }

  async function saveView(e: SubmitEvent) {
    e.preventDefault();
    const name = viewName.trim();
    if (!name || !session.user) return;
    const views = [...(session.prefs?.savedViews ?? []).filter((v) => v.name !== name), { name, path: location.pathname + location.search }];
    await session.setPrefs({ savedViews: views });
    saving = false;
    viewName = '';
    toast.show(`Saved “${name}”. It's on your home page.`);
  }

  // Chips for what's active, each removable.
  const chips = $derived.by(() => {
    const out: { label: string; clear: () => void }[] = [];
    if (f.artist) out.push({ label: `Artist: ${f.artist}`, clear: () => ((artistText = ''), apply({ artist: '' })) });
    if (f.album) out.push({ label: `Album: ${f.album}`, clear: () => ((albumText = ''), apply({ album: '' })) });
    for (const l of offers.lists) for (const v of f[l]) out.push({ label: `${LIST_LABELS[l]}: ${v}`, clear: () => apply({ [l]: f[l].filter((x) => x !== v) }) });
    for (const d of f.decade) out.push({ label: `${d}s`, clear: () => apply({ decade: f.decade.filter((x) => x !== d) }) });
    if (f.yearFrom || f.yearTo) out.push({ label: `Years ${f.yearFrom ?? '…'}–${f.yearTo ?? '…'}`, clear: () => apply({ yearFrom: null, yearTo: null }) });
    if (f.played) out.push({ label: f.played === 'played' ? 'Played' : 'Never played', clear: () => apply({ played: '' }) });
    if (f.rating) out.push({ label: `${'★'.repeat(f.rating)} or more`, clear: () => apply({ rating: 0 }) });
    if (f.addedDays) out.push({ label: `Added in ${addedLabel(f.addedDays)}`, clear: () => apply({ addedDays: 0 }) });
    return out;
  });

  function addedLabel(d: number) {
    return d === 7 ? 'the last week' : d === 30 ? 'the last month' : d === 90 ? 'the last 3 months' : d === 365 ? 'the last year' : `${d} days`;
  }
</script>

<div class="bar">
  <label class="find">
    <Icon name="search" />
    <input type="search" bind:value={text} oninput={() => typed('q', text)} placeholder={kind === 'artist' ? 'Filter artists' : kind === 'album' ? 'Filter by title' : 'Filter songs by title'} aria-label="Filter by title" />
  </label>
  <div class="row-gap">
    <select
      class="inline"
      aria-label="Sort by"
      value={f.sort}
      onchange={(e) => {
        apply({ sort: e.currentTarget.value, dir: '' });
        onsort?.(e.currentTarget.value);
      }}>
      {#each SORTS[kind] as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
    </select>
    {#if f.sort !== 'random'}
      <button class="btn small dir" onclick={() => apply({ dir: isDesc(f) ? 'asc' : 'desc' })} aria-label={isDesc(f) ? 'Descending' : 'Ascending'} title={isDesc(f) ? 'Descending' : 'Ascending'}>
        <Icon name={isDesc(f) ? 'down' : 'up'} />
      </button>
    {/if}
    <button class="btn small" class:on={open || count > 0} aria-expanded={open} onclick={() => (open = !open)}>
      <Icon name="filter" /> Filters{#if count}<span class="badge">{count}</span>{/if}
    </button>
    {#if count || f.q || f.sort !== defaultSort}
      <button class="btn ghost small" onclick={() => (saving = !saving)} title="Save this view"><Icon name="bookmark" /> Save</button>
    {/if}
  </div>
</div>

{#if saving}
  <form class="save card" onsubmit={saveView}>
    <input bind:value={viewName} placeholder="Name, e.g. 80s funk I never played" maxlength="40" aria-label="Name for this view" />
    <button class="btn primary small" type="submit">Save view</button>
    <button class="btn ghost small" type="button" onclick={() => (saving = false)}>Cancel</button>
  </form>
{/if}

{#if chips.length}
  <div class="active">
    {#each chips as c (c.label)}
      <button class="achip" onclick={c.clear} aria-label="Remove {c.label}">{c.label} <Icon name="close" size="0.9em" /></button>
    {/each}
    <button class="btn ghost small" onclick={clearAll}>Clear all</button>
  </div>
{/if}

{#if open}
  <button class="scrim" aria-label="Close filters" onclick={() => (open = false)}></button>
  <div class="panel card">
    <div class="sheet-head">
      <strong>Filters</strong>
      {#if count}<button class="btn ghost small" onclick={clearAll}>Clear all</button>{/if}
    </div>
    {#if offers.artist || offers.album}
      <div class="two">
        {#if offers.artist}
          <label class="field"><span>Artist name contains</span><input bind:value={artistText} oninput={() => typed('artist', artistText)} /></label>
        {/if}
        {#if offers.album}
          <label class="field"><span>Album title contains</span><input bind:value={albumText} oninput={() => typed('album', albumText)} /></label>
        {/if}
      </div>
    {/if}

    {#if !options}
      <div class="loading"></div>
    {:else}
      {#each offers.lists as l (l)}
        {#if options[l].length || f[l].length}
          <div class="group">
            <span class="lbl">{LIST_LABELS[l]}{kind === 'track' && (l === 'genre' || l === 'style' || l === 'label') ? ' (of the album)' : ''}</span>
            <ChipPicker options={options[l]} selected={f[l]} onchange={(v) => apply({ [l]: v } as Partial<Record<ListField, string[]>>)} />
          </div>
        {/if}
      {/each}
      {#if offers.years && options.decade.length}
        <div class="group">
          <span class="lbl">Decade</span>
          <ChipPicker options={options.decade.map(String)} selected={f.decade.map(String)} format={(d) => `${d}s`} onchange={(v) => apply({ decade: v.map(Number) })} />
        </div>
      {/if}
    {/if}

    {#if offers.years}
      <div class="group">
        <span class="lbl">Years</span>
        <div class="row-gap">
          <input class="year" type="number" min="1900" max="2100" placeholder="From" value={f.yearFrom ?? ''} onchange={(e) => apply({ yearFrom: Number(e.currentTarget.value) || null })} aria-label="From year" />
          <span class="muted">–</span>
          <input class="year" type="number" min="1900" max="2100" placeholder="To" value={f.yearTo ?? ''} onchange={(e) => apply({ yearTo: Number(e.currentTarget.value) || null })} aria-label="To year" />
        </div>
      </div>
    {/if}

    <div class="three">
      <div class="group">
        <span class="lbl">Played</span>
        <div class="seg">
          <button class:on={!f.played} onclick={() => apply({ played: '' })}>Any</button>
          <button class:on={f.played === 'played'} onclick={() => apply({ played: 'played' })}>Played</button>
          <button class:on={f.played === 'unplayed'} onclick={() => apply({ played: 'unplayed' })}>Never</button>
        </div>
      </div>
      <div class="group">
        <span class="lbl">Rating</span>
        <div class="seg">
          <button class:on={!f.rating} onclick={() => apply({ rating: 0 })}>Any</button>
          {#each [3, 4, 5] as r (r)}<button class:on={f.rating === r} onclick={() => apply({ rating: r })}>{r}★+</button>{/each}
        </div>
      </div>
      <div class="group">
        <span class="lbl">Added</span>
        <div class="seg">
          <button class:on={!f.addedDays} onclick={() => apply({ addedDays: 0 })}>Any time</button>
          {#each [[7, 'Week'], [30, 'Month'], [365, 'Year']] as [d, l] (d)}<button class:on={f.addedDays === d} onclick={() => apply({ addedDays: Number(d) })}>{l}</button>{/each}
        </div>
      </div>
    </div>
    <button class="btn primary big done" onclick={() => (open = false)}>Done</button>
  </div>
{/if}

<style>
  .bar {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 0.75rem;
  }
  .find {
    flex: 1;
    min-width: 200px;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0 0.75rem;
    border-radius: 10px;
    background: var(--bg-2);
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .find:focus-within {
    border-color: var(--accent);
  }
  .find input {
    border: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    padding: 0.55em 0 !important;
    color: var(--text);
  }
  .btn.on {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
    color: var(--accent-2);
  }
  .dir {
    padding: 0.35em 0.55em;
  }
  .badge {
    background: var(--accent);
    color: var(--accent-ink);
    border-radius: 999px;
    font-size: 0.72rem;
    padding: 0 0.45em;
    margin-left: 0.15em;
  }
  .active {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    margin-bottom: 0.75rem;
  }
  .achip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.82rem;
    font-weight: 700;
    padding: 0.3em 0.6em 0.3em 0.75em;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--text);
  }
  .achip:hover {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .panel {
    padding: 1.1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin-bottom: 1.25rem;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .lbl {
    font-size: 0.8rem;
    font-weight: 800;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0.75rem;
  }
  .three {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem 2rem;
  }
  .year {
    width: 6.5em !important;
  }
  .scrim,
  .sheet-head,
  .done {
    display: none;
  }
  /* Phones: the filters slide up as a sheet; the results show when it's closed. */
  @media (max-width: 760px) {
    .scrim {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 70;
      background: rgba(0, 0, 0, 0.45);
    }
    .panel {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 71;
      max-height: 85vh;
      overflow-y: auto;
      margin: 0;
      border-radius: 18px 18px 0 0;
      background: var(--bg-2);
      padding-bottom: calc(1rem + env(safe-area-inset-bottom));
      animation: sheet 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .sheet-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 1.15rem;
    }
    .done {
      display: inline-flex;
      position: sticky;
      bottom: 0;
      width: 100%;
    }
    .bar .find {
      flex-basis: 100%;
    }
  }
  @keyframes sheet {
    from {
      transform: translateY(100%);
    }
  }
  .save {
    display: flex;
    gap: 0.5rem;
    padding: 0.6rem;
    margin-bottom: 0.75rem;
    align-items: center;
  }
  .save input {
    flex: 1;
  }
</style>
