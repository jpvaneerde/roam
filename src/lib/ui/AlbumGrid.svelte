<script lang="ts">
  import type { Album } from '../server';
  import AlbumCard from './AlbumCard.svelte';

  let { albums, sub = 'artist', row = false }: { albums: Album[]; sub?: 'artist' | 'year'; row?: boolean } = $props();
</script>

<div class="grid" class:row>
  {#each albums as a (a.id)}
    <AlbumCard album={a} {sub} />
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--grid-min, 170px), 1fr));
    gap: var(--gap, 1.4rem) 1.1rem;
  }
  /* One scrolling row (home page shelves). */
  .grid.row {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: var(--grid-min, 170px);
    overflow-x: auto;
    padding-bottom: 0.5rem;
    scroll-snap-type: x proximity;
    scrollbar-width: thin;
  }
  .grid.row > :global(*) {
    scroll-snap-align: start;
  }
</style>
