<script lang="ts">
  import type { Album } from '../server';
  import { router } from '../router.svelte';
  import { playAlbum } from '../actions';
  import Cover from './Cover.svelte';
  import Icon from './Icon.svelte';

  let { album, sub = 'artist' }: { album: Album; sub?: 'artist' | 'year' } = $props();
</script>

<div class="card-album">
  <div class="frame">
    <a href="/album/{album.id}" onclick={router.link} class="cover-link" aria-label="{album.title} by {album.artist}">
      <Cover thumb={album.thumb} size={260} />
    </a>
    <button class="play" onclick={() => playAlbum(album.id)} aria-label="Play {album.title}"><Icon name="play" size="1.3em" /></button>
  </div>
  <a href="/album/{album.id}" onclick={router.link} class="title">{album.title}</a>
  <div class="sub muted">
    {#if sub === 'artist' && album.artistId}
      <a href="/artist/{album.artistId}" onclick={router.link}>{album.artist}</a>
    {:else if sub === 'artist'}
      {album.artist}
    {/if}
    {#if album.year}<span class="year">{sub === 'artist' ? ' · ' : ''}{album.year}</span>{/if}
  </div>
</div>

<style>
  .card-album {
    position: relative;
    min-width: 0;
  }
  .cover-link {
    display: block;
    transition: transform 0.15s;
  }
  .cover-link:hover {
    transform: translateY(-2px);
  }
  .frame {
    position: relative;
  }
  .play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 2.6em;
    height: 2.6em;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
    opacity: 0;
    translate: 0 6px;
    transition: opacity 0.15s, translate 0.15s;
  }
  .card-album:hover .play,
  .play:focus-visible {
    opacity: 1;
    translate: 0 0;
  }
  @media (hover: none) {
    .play {
      display: none;
    }
  }
  .title {
    display: block;
    margin-top: 0.55rem;
    font-weight: 700;
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub {
    font-size: 0.875rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub a {
    color: inherit;
    text-decoration: none;
  }
  .sub a:hover,
  .title:hover {
    text-decoration: underline;
  }
</style>
