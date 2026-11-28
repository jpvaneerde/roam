<script lang="ts">
  import { untrack } from 'svelte';
  import { api, qs, type Artist, type Page } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { router } from '../lib/router.svelte';
  import Cover from '../lib/ui/Cover.svelte';
  import Sentinel from '../lib/ui/Sentinel.svelte';

  let artists = $state<Artist[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let sort = $state<'name' | 'added'>('name');
  let seq = 0;

  async function more(reset = false) {
    if (loading && !reset) return;
    const my = reset ? ++seq : seq;
    if (reset) {
      artists = [];
      total = 0;
    }
    loading = true;
    try {
      const r = await api.get<Page<Artist>>(`/artists${qs({ lib: libraries.current, sort, start: artists.length, size: 80 })}`);
      if (my !== seq) return;
      artists = [...artists, ...r.items];
      total = r.total;
      error = null;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      if (my === seq) loading = false;
    }
  }

  $effect(() => {
    void libraries.current;
    void sort;
    if (libraries.current) untrack(() => void more(true));
  });
</script>

<div class="page-head">
  <h1>Artists <span class="muted count tabular">{total || ''}</span></h1>
  <div class="seg" role="group" aria-label="Sort">
    <button class:on={sort === 'name'} onclick={() => (sort = 'name')}>A–Z</button>
    <button class:on={sort === 'added'} onclick={() => (sort = 'added')}>Recently added</button>
  </div>
</div>

{#if error}<p class="notice error">{error}</p>{/if}
<div class="grid">
  {#each artists as a (a.id)}
    <a class="artist" href="/artist/{a.id}" onclick={router.link}>
      <Cover thumb={a.thumb} size={220} round alt="" />
      <span class="name">{a.name}</span>
    </a>
  {/each}
</div>
{#if loading}<div class="loading"></div>{/if}
<Sentinel more={() => more()} active={!loading && artists.length < total} />

<style>
  .count {
    font-size: 0.55em;
    font-weight: 700;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(calc(var(--grid-min) * 0.85), 1fr));
    gap: 1.5rem 1.1rem;
  }
  .artist {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    text-decoration: none;
    color: var(--text);
    text-align: center;
  }
  .artist:hover .name {
    color: var(--accent-2);
  }
  .name {
    font-weight: 700;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
