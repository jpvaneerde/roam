<script lang="ts">
  import { untrack } from 'svelte';
  import type { Artist } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { router } from '../lib/router.svelte';
  import { Browser } from '../lib/browse.svelte';
  import Cover from '../lib/ui/Cover.svelte';
  import FilterBar from '../lib/ui/FilterBar.svelte';
  import Sentinel from '../lib/ui/Sentinel.svelte';

  const list = new Browser<Artist>();

  $effect(() => {
    const lib = libraries.current;
    const q = new URLSearchParams(router.query);
    q.set('lib', lib);
    if (lib) untrack(() => list.reset(`/artists?${q.toString()}`));
  });
</script>

<div class="page-head">
  <h1>Artists <span class="muted count tabular">{list.total || ''}</span></h1>
</div>
<FilterBar kind="artist" defaultSort="name" />

{#if list.error}<p class="notice error">{list.error}</p>{/if}
{#if !list.loading && !list.items.length && !list.error}<p class="empty">No artists match.</p>{/if}
<div class="grid">
  {#each list.items as a (a.id)}
    <a class="artist" href="/artist/{a.id}" onclick={router.link}>
      <Cover thumb={a.thumb} size={220} round alt="" />
      <span class="name">{a.name}</span>
    </a>
  {/each}
</div>
{#if list.loading}<div class="loading"></div>{/if}
<Sentinel more={() => list.more(80)} active={!list.done} />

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
