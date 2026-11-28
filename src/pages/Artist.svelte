<script lang="ts">
  import { untrack } from 'svelte';
  import { api, art, type Album, type Artist } from '../lib/server';
  import { artistRadio, playArtist } from '../lib/actions';
  import { session } from '../lib/session.svelte';
  import { router } from '../lib/router.svelte';
  import AlbumGrid from '../lib/ui/AlbumGrid.svelte';
  import Cover from '../lib/ui/Cover.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  let { id }: { id: string } = $props();
  let artist = $state<Artist | null>(null);
  let albums = $state<Album[]>([]);
  let error = $state<string | null>(null);
  let more = $state(false);

  $effect(() => {
    artist = null;
    error = null;
    const key = id;
    untrack(() => api
      .get<{ artist: Artist; albums: Album[] }>(`/artists/${encodeURIComponent(key)}`)
      .then((r) => {
        artist = r.artist;
        albums = r.albums;
      })
      .catch((e) => (error = e.message)));
    void key;
  });
</script>

{#if error}
  <p class="notice error">{error}</p>
{:else if !artist}
  <div class="loading"></div>
{:else}
  <section class="hero" style:--bgimg={artist.thumb ? `url("${art(artist.thumb, 600)}")` : 'none'}>
    <div class="pic"><Cover thumb={artist.thumb} size={300} round alt="" /></div>
    <div class="info">
      <span class="kind muted">Artist</span>
      <h1>{artist.name}</h1>
      <p class="muted">
        {albums.length} {albums.length === 1 ? 'album' : 'albums'}
        {#each (artist.genres ?? []).slice(0, 4) as g, i (g)}{i ? ', ' : ' · '}<a href="/artists?genre={encodeURIComponent(g)}" onclick={router.link}>{g}</a>{/each}
      </p>
      <div class="row-gap">
        <button class="btn primary big" onclick={() => playArtist(artist!.id, false)}><Icon name="play" /> Play</button>
        <button class="btn big" onclick={() => playArtist(artist!.id, true)}><Icon name="shuffle" /> Shuffle</button>
        {#if session.site?.features.mixes !== false}
          <button class="btn big" onclick={() => artistRadio(artist!)} title="Endless: {artist.name} and similar artists"><Icon name="radio" /> Radio</button>
        {/if}
      </div>
    </div>
  </section>

  {#if artist.summary}
    <p class="summary muted" class:clamp={!more}>{artist.summary}</p>
    {#if artist.summary.length > 300}<button class="btn ghost small" onclick={() => (more = !more)}>{more ? 'Less' : 'More'}</button>{/if}
  {/if}

  <section class="section">
    <h2>Albums</h2>
    <AlbumGrid {albums} sub="year" />
  </section>
{/if}

<style>
  .hero {
    display: flex;
    align-items: center;
    gap: 2rem;
    margin: 1.25rem 0 1.25rem;
  }
  .pic {
    width: min(200px, 34vw);
    flex: none;
  }
  .info {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  .info p {
    margin: 0 0 0.6rem;
  }
  .info p a {
    color: inherit;
  }
  .kind {
    font-size: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  h1 {
    font-size: clamp(1.8rem, 5vw, 3.4rem);
  }
  .summary {
    max-width: 75ch;
    margin: 0;
    white-space: pre-line;
  }
  .clamp {
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  @media (max-width: 640px) {
    .hero {
      flex-direction: column;
      text-align: center;
    }
    .info {
      align-items: center;
    }
  }
</style>
