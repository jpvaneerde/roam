<script lang="ts">
  import { untrack } from 'svelte';
  import { api, qs, type Album, type Page, type Prefs } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { session } from '../lib/session.svelte';
  import AlbumGrid from '../lib/ui/AlbumGrid.svelte';
  import Sentinel from '../lib/ui/Sentinel.svelte';

  const SORTS: { id: Prefs['albumSort']; label: string }[] = [
    { id: 'added', label: 'Recently added' },
    { id: 'title', label: 'Title' },
    { id: 'artist', label: 'Artist' },
    { id: 'year', label: 'Year' },
  ];

  let albums = $state<Album[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let seq = 0;
  const sort = $derived(session.prefs?.albumSort ?? 'added');

  async function more(reset = false) {
    if (loading && !reset) return;
    const my = reset ? ++seq : seq;
    if (reset) {
      albums = [];
      total = 0;
    }
    loading = true;
    try {
      const r = await api.get<Page<Album>>(`/albums${qs({ lib: libraries.current, sort, start: albums.length, size: 60 })}`);
      if (my !== seq) return;
      albums = [...albums, ...r.items];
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
  <h1>Albums <span class="muted count tabular">{total || ''}</span></h1>
  <label class="row-gap">
    <span class="muted">Sort</span>
    <select class="inline" value={sort} onchange={(e) => session.setPrefs({ albumSort: e.currentTarget.value as Prefs['albumSort'] })}>
      {#each SORTS as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
    </select>
  </label>
</div>

{#if error}<p class="notice error">{error}</p>{/if}
<AlbumGrid {albums} />
{#if loading}<div class="loading"></div>{/if}
<Sentinel more={() => more()} active={!loading && albums.length < total} />

<style>
  .count {
    font-size: 0.55em;
    font-weight: 700;
  }
</style>
