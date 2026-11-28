<script lang="ts">
  import { untrack } from 'svelte';
  import { api, qs, type Album } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { session } from '../lib/session.svelte';
  import { router } from '../lib/router.svelte';
  import { shuffleLibrary } from '../lib/actions';
  import AlbumGrid from '../lib/ui/AlbumGrid.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  let data = $state<{ recentlyAdded: Album[]; recentlyPlayed: Album[] } | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    const lib = libraries.current;
    if (!lib) return;
    untrack(() => api
      .get<{ recentlyAdded: Album[]; recentlyPlayed: Album[] }>(`/home${qs({ lib })}`)
      .then((r) => (data = r))
      .catch((e) => (error = e.message)));
  });

  const hour = new Date().getHours();
  const greeting = hour < 6 ? 'Late night listening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
</script>

<div class="page-head">
  <div>
    <h1>{greeting}, {session.user?.name.split(' ')[0]}</h1>
  </div>
  <button class="btn primary" onclick={shuffleLibrary}><Icon name="shuffle" /> Shuffle everything</button>
</div>

{#if error}
  <p class="notice error">{error}</p>
{:else if !data}
  <div class="loading"></div>
{:else}
  {#if data.recentlyPlayed.length}
    <section class="section">
      <h2>Recently played</h2>
      <AlbumGrid albums={data.recentlyPlayed} row />
    </section>
  {/if}
  <section class="section">
    <div class="section-head">
      <h2>Recently added</h2>
      <a href="/albums" onclick={router.link}>All albums</a>
    </div>
    {#if data.recentlyAdded.length}
      <AlbumGrid albums={data.recentlyAdded} />
    {:else}
      <p class="empty">No albums in this library yet.</p>
    {/if}
  </section>
{/if}
