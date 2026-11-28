<script lang="ts">
  import { onMount } from 'svelte';
  import { api, qs, type Album, type Artist, type Track } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { router } from '../lib/router.svelte';
  import AlbumGrid from '../lib/ui/AlbumGrid.svelte';
  import TrackList from '../lib/ui/TrackList.svelte';
  import Cover from '../lib/ui/Cover.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  let q = $state(router.query.get('q') ?? '');
  let result = $state<{ artists: Artist[]; albums: Album[]; tracks: Track[] } | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let timer: number | undefined;
  let seq = 0;
  let input: HTMLInputElement;

  async function search() {
    const term = q.trim();
    history.replaceState(null, '', term ? `/search?q=${encodeURIComponent(term)}` : '/search');
    if (term.length < 2) {
      result = null;
      return;
    }
    const my = ++seq;
    busy = true;
    try {
      const r = await api.get<{ artists: Artist[]; albums: Album[]; tracks: Track[] }>(`/search${qs({ q: term, lib: libraries.current })}`);
      if (my === seq) {
        result = r;
        error = null;
      }
    } catch (e) {
      if (my === seq) error = (e as Error).message;
    } finally {
      if (my === seq) busy = false;
    }
  }

  function onInput() {
    clearTimeout(timer);
    timer = window.setTimeout(search, 250);
  }

  onMount(() => {
    input.focus();
    if (q) void search();
  });

  const empty = $derived(result && !result.artists.length && !result.albums.length && !result.tracks.length);
</script>

<div class="page-head"><h1>Search</h1></div>

<label class="box">
  <Icon name="search" size="1.3em" />
  <input bind:this={input} bind:value={q} oninput={onInput} type="search" placeholder="Artists, albums, songs" aria-label="Search" autocomplete="off" />
</label>

{#if error}<p class="notice error">{error}</p>{/if}
{#if busy && !result}<div class="loading"></div>{/if}
{#if empty}<p class="empty">Nothing found for “{q}”.</p>{/if}

{#if result}
  {#if result.artists.length}
    <section class="section">
      <h2>Artists</h2>
      <div class="artists">
        {#each result.artists as a (a.id)}
          <a href="/artist/{a.id}" onclick={router.link} class="artist">
            <span class="pic"><Cover thumb={a.thumb} size={120} round /></span>
            <span>{a.name}</span>
          </a>
        {/each}
      </div>
    </section>
  {/if}
  {#if result.tracks.length}
    <section class="section">
      <h2>Songs</h2>
      <TrackList tracks={result.tracks} mode="mixed" />
    </section>
  {/if}
  {#if result.albums.length}
    <section class="section">
      <h2>Albums</h2>
      <AlbumGrid albums={result.albums} />
    </section>
  {/if}
{/if}

<style>
  .box {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0 1rem;
    border-radius: 14px;
    background: var(--bg-2);
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .box:focus-within {
    border-color: var(--accent);
  }
  .box input {
    border: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    font-size: 1.15rem;
    padding: 0.85rem 0 !important;
    color: var(--text);
  }
  .artists {
    display: flex;
    gap: 1.25rem;
    overflow-x: auto;
    padding-bottom: 0.5rem;
  }
  .artist {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    width: 120px;
    flex: none;
    text-decoration: none;
    color: var(--text);
    font-weight: 700;
    text-align: center;
  }
  .pic {
    width: 110px;
  }
</style>
