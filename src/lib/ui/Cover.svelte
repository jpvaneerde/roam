<script lang="ts">
  // An album cover. Corner style follows the user's choice (square / rounded / record).
  import { art } from '../server';

  let { thumb, size = 300, alt = '', round = false }: { thumb: string | null | undefined; size?: number; alt?: string; round?: boolean } = $props();
  let failed = $state(false);
  const src = $derived(failed ? null : art(thumb, size));
</script>

<div class="cover" class:round>
  {#if src}
    <img {src} {alt} loading="lazy" decoding="async" onerror={() => (failed = true)} />
  {:else}
    <div class="blank" aria-hidden="true"><i></i></div>
  {/if}
</div>

<style>
  .cover {
    position: relative;
    aspect-ratio: 1;
    width: 100%;
    overflow: hidden;
    border-radius: var(--cover-radius, 8px);
    background: var(--bg-2);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.25);
  }
  .cover.round {
    border-radius: 50%;
  }
  :global(body.covers-rounded) .cover:not(.round) {
    --cover-radius: 18px;
  }
  :global(body.covers-record) .cover:not(.round) {
    --cover-radius: 50%;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .blank {
    position: absolute;
    inset: 0;
    background:
      repeating-radial-gradient(circle at 50% 50%, transparent 0 2px, var(--vinyl-groove) 2px 3px),
      radial-gradient(circle at 50% 50%, #1d2130 0 33%, var(--vinyl) 34% 100%);
  }
  .blank i {
    position: absolute;
    inset: 32%;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, var(--accent-2), var(--accent) 55%, var(--accent-deep));
  }
</style>
