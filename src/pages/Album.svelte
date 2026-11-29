<script lang="ts">
  import { live } from '../lib/live.svelte';
  import { addToJam } from '../lib/jam.svelte';
  import { untrack } from 'svelte';
  import { api, time, type Album, type Track } from '../lib/server';
  import { router } from '../lib/router.svelte';
  import { player } from '../lib/player.svelte';
  import { albumNext, albumRadio, albumToQueue } from '../lib/actions';
  import { session } from '../lib/session.svelte';
  import Cover from '../lib/ui/Cover.svelte';
  import TrackList from '../lib/ui/TrackList.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import More from '../lib/ui/More.svelte';

  let { id }: { id: string } = $props();
  let album = $state<Album | null>(null);
  let tracks = $state<Track[]>([]);
  let error = $state<string | null>(null);

  $effect(() => {
    album = null;
    error = null;
    const key = id;
    untrack(() => api
      .get<{ album: Album; tracks: Track[] }>(`/albums/${encodeURIComponent(key)}`)
      .then((r) => {
        album = r.album;
        tracks = r.tracks;
      })
      .catch((e) => (error = e.message)));
    void key;
  });

  const total = $derived(tracks.reduce((s, t) => s + t.duration, 0));
  const formats = $derived([...new Set(tracks.map((t) => (t.codec ?? '').toUpperCase()).filter(Boolean))].join(' / '));
</script>

{#if error}
  <p class="notice error">{error}</p>
{:else if !album}
  <div class="loading"></div>
{:else}
  <section class="hero">
    <div class="art"><Cover thumb={album.thumb} size={500} alt="{album.title} cover" /></div>
    <div class="info">
      <span class="kind muted">Album</span>
      <h1>{album.title}</h1>
      <p class="by">
        {#if album.artistId}<a href="/artist/{album.artistId}" onclick={router.link}>{album.artist}</a>{:else}{album.artist}{/if}
      </p>
      <p class="facts muted">
        {#if album.year}<a href="/albums?yearFrom={album.year}&yearTo={album.year}" onclick={router.link}>{album.year}</a> · {/if}
        {[`${tracks.length} tracks`, time(total), formats].filter(Boolean).join(' · ')}
        {#if album.label} · <a href="/albums?label={encodeURIComponent(album.label)}" onclick={router.link}>{album.label}</a>{/if}
      </p>
      {#if album.genres?.length}<p class="genres">{#each album.genres as g (g)}<a class="chip" href="/albums?genre={encodeURIComponent(g)}" onclick={router.link}>{g}</a>{/each}</p>{/if}
      <div class="row-gap actions">
        <button class="btn primary big" onclick={() => player.playList(tracks)}><Icon name="play" /> Play</button>
        <button class="btn big" onclick={() => player.playList(tracks, 0, { shuffle: true })}><Icon name="shuffle" /> Shuffle</button>
        <More
          items={[
            { label: `Play next in ${live.myJam?.name}`, icon: 'jam', hidden: !live.myJam || live.myJam.role === 'none', run: () => addToJam(tracks, 'next') },
            { label: `Add to ${live.myJam?.name}`, icon: 'jam', hidden: !live.myJam || live.myJam.role === 'none', run: () => addToJam(tracks, 'end') },
            { label: 'Play next', icon: 'playnext', run: () => albumNext(album!) },
            { label: 'Add to queue', icon: 'queue', run: () => albumToQueue(album!) },
            { label: 'Album radio', icon: 'radio', hidden: session.site?.features.mixes === false, run: () => albumRadio(album!) },
          ]} />
      </div>
    </div>
  </section>

  {#if album.summary}<p class="summary muted">{album.summary}</p>{/if}

  <TrackList {tracks} />
{/if}

<style>
  .hero {
    display: flex;
    gap: 2rem;
    align-items: flex-end;
    margin: 1.25rem 0 1.75rem;
  }
  .art {
    width: min(260px, 40vw);
    flex: none;
  }
  .info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .kind {
    font-size: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  h1 {
    font-size: clamp(1.7rem, 4vw, 3rem);
  }
  .by {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 700;
  }
  .by a {
    color: var(--text);
    text-decoration: none;
  }
  .by a:hover {
    text-decoration: underline;
  }
  .facts {
    margin: 0;
    font-size: 0.9rem;
  }
  .genres {
    margin: 0.2rem 0 0;
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .facts a {
    color: inherit;
    text-decoration: none;
  }
  .facts a:hover {
    text-decoration: underline;
    color: var(--text);
  }
  .chip:hover {
    border-color: var(--accent);
  }
  .chip {
    color: var(--text);
    text-decoration: none;
    font-size: 0.75rem;
    font-weight: 700;
    padding: 0.15em 0.6em;
    border-radius: 999px;
    background: var(--card);
    border: 1px solid var(--line);
  }
  .actions {
    margin-top: 0.8rem;
  }
  .summary {
    max-width: 75ch;
    margin: 0 0 1.5rem;
  }
  @media (max-width: 640px) {
    .hero {
      flex-direction: column;
      align-items: flex-start;
      gap: 1rem;
    }
    .art {
      width: min(320px, 80vw);
      align-self: center;
    }
  }
</style>
