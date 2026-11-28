<script lang="ts">
  import { untrack } from 'svelte';
  import { type Album } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { session } from '../lib/session.svelte';
  import { router } from '../lib/router.svelte';
  import { Browser } from '../lib/browse.svelte';
  import AlbumGrid from '../lib/ui/AlbumGrid.svelte';
  import FilterBar from '../lib/ui/FilterBar.svelte';
  import Sentinel from '../lib/ui/Sentinel.svelte';

  const list = new Browser<Album>();
  const defaultSort = $derived(session.prefs?.albumSort ?? 'added');

  $effect(() => {
    const lib = libraries.current;
    const q = new URLSearchParams(router.query);
    if (!q.get('sort')) q.set('sort', defaultSort);
    q.set('lib', lib);
    if (lib) untrack(() => list.reset(`/albums?${q.toString()}`));
  });
</script>

<div class="page-head">
  <h1>Albums <span class="muted count tabular">{list.total || ''}</span></h1>
</div>
<FilterBar kind="album" {defaultSort} onsort={(s) => session.setPrefs({ albumSort: s })} />

{#if list.error}<p class="notice error">{list.error}</p>{/if}
{#if !list.loading && !list.items.length && !list.error}<p class="empty">No albums match.</p>{/if}
<AlbumGrid albums={list.items} />
{#if list.loading}<div class="loading"></div>{/if}
<Sentinel more={() => list.more()} active={!list.done} />

<style>
  .count {
    font-size: 0.55em;
    font-weight: 700;
  }
</style>
