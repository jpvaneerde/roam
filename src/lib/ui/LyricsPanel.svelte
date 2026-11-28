<script lang="ts">
  import { lyrics } from '../lyrics.svelte';
  import { player } from '../player.svelte';
  import { session } from '../session.svelte';

  let box: HTMLDivElement;
  let userScrolledAt = 0;
  const size = $derived(session.prefs?.lyricsSize ?? 'm');

  $effect(() => {
    void lyrics.load(player.current?.id ?? null);
  });

  // Keep the sung line in the middle, unless the listener is scrolling around.
  $effect(() => {
    const i = lyrics.active;
    if (i < 0 || !box || Date.now() - userScrolledAt < 4000) return;
    const el = box.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (el) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  });

  function seek(t: number) {
    userScrolledAt = 0;
    player.seek(t / 1000);
    if (!player.playing) void player.play();
  }
</script>

<div
  class="lyrics size-{size}"
  role="region"
  aria-label="Lyrics"
  bind:this={box}
  onwheel={() => (userScrolledAt = Date.now())}
  ontouchmove={() => (userScrolledAt = Date.now())}>
  {#if lyrics.loading}
    <div class="loading"></div>
  {:else if lyrics.error}
    <p class="muted">{lyrics.error}</p>
  {:else if !lyrics.current}
    <div class="none">
      <p>No lyrics for this song.</p>
      <p class="muted small">
        Put an <code>.lrc</code> or <code>.txt</code> file with the same name next to the song (LyricSync makes these) and refresh its metadata in Plex.
        {#if session.isAdmin && !session.site?.lyrics.lrclib}Or turn on the LRCLIB lookup under Admin → Features.{/if}
      </p>
    </div>
  {:else if lyrics.current.lines}
    <div class="pad"></div>
    {#each lyrics.current.lines as l, i (i)}
      <button data-i={i} class="line" class:on={i === lyrics.active} class:past={i < lyrics.active} class:gap={!l.text} onclick={() => seek(l.t)}>
        {l.text || '♪'}
      </button>
    {/each}
    <div class="pad"></div>
  {:else}
    <p class="plain">{lyrics.current.text}</p>
  {/if}
  {#if lyrics.current}<p class="source muted">Lyrics: {lyrics.current.source}</p>{/if}
</div>

<style>
  .lyrics {
    height: 100%;
    overflow-y: auto;
    padding: 0 1rem;
    scrollbar-width: thin;
    --fs: 1.55rem;
    -webkit-mask: linear-gradient(transparent, #000 12%, #000 88%, transparent);
    mask: linear-gradient(transparent, #000 12%, #000 88%, transparent);
  }
  .size-s {
    --fs: 1.2rem;
  }
  .size-l {
    --fs: 2rem;
  }
  .pad {
    height: 40%;
  }
  .line {
    display: block;
    width: 100%;
    text-align: left;
    font-size: var(--fs);
    font-weight: 800;
    line-height: 1.25;
    letter-spacing: -0.01em;
    padding: 0.3em 0.2em;
    border-radius: 10px;
    color: var(--text);
    opacity: 0.35;
    transition:
      opacity 0.25s,
      transform 0.25s;
    transform-origin: left center;
  }
  .line:hover {
    opacity: 0.7;
  }
  .line.past {
    opacity: 0.5;
  }
  .line.on {
    opacity: 1;
    color: var(--accent-2);
    transform: scale(1.03);
  }
  .line.gap {
    font-size: calc(var(--fs) * 0.7);
  }
  .plain {
    white-space: pre-line;
    font-size: calc(var(--fs) * 0.75);
    font-weight: 700;
    line-height: 1.5;
    margin: 1.5rem 0;
  }
  .none {
    padding: 3rem 0.5rem;
    text-align: center;
  }
  .small {
    font-size: 0.85rem;
  }
  .source {
    font-size: 0.75rem;
    text-align: center;
    padding-bottom: 1rem;
  }
</style>
