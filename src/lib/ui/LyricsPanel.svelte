<script lang="ts">
  // Timed lyrics. By default for what plays here; the jam page passes the jam's song and position.
  import type { Lyrics } from '../server';
  import { cachedLyrics, fetchLyrics, lineAt } from '../lyrics.svelte';
  import { player } from '../player.svelte';
  import { session } from '../session.svelte';

  let {
    trackId = undefined,
    position = undefined,
    onseek = undefined,
  }: { trackId?: string | null; position?: () => number; onseek?: ((seconds: number) => void) | null } = $props();

  let box: HTMLDivElement;
  let userScrolledAt = 0;
  const size = $derived(session.prefs?.lyricsSize ?? 'm');
  const id = $derived(trackId === undefined ? (player.current?.id ?? null) : trackId);

  const lyrics = $state<{ current: Lyrics | null; loading: boolean; error: string | null }>({ current: null, loading: false, error: null });
  $effect(() => {
    const want = id;
    lyrics.error = null;
    if (!want) {
      lyrics.current = null;
      return;
    }
    const hit = cachedLyrics(want);
    if (hit !== undefined) {
      lyrics.current = hit;
      lyrics.loading = false;
      return;
    }
    lyrics.current = null;
    lyrics.loading = true;
    fetchLyrics(want)
      .then((l) => want === id && (lyrics.current = l))
      .catch((e) => want === id && (lyrics.error = (e as Error).message))
      .finally(() => want === id && (lyrics.loading = false));
  });

  // Where the song is now. Our own player updates many times a second; others' positions are
  // worked out from their last report, so tick a clock for those.
  let clock = $state(Date.now());
  $effect(() => {
    if (!position) return;
    const t = setInterval(() => (clock = Date.now()), 250);
    return () => clearInterval(t);
  });
  const at = $derived.by(() => {
    void clock;
    return position ? position() : player.position;
  });
  const active = $derived(lineAt(lyrics.current, at));

  // Keep the sung line in the middle, unless the listener is scrolling around. A big jump (back
  // from the background, a seek) goes there at once.
  let lastActive = -1;
  $effect(() => {
    const i = active;
    if (i < 0 || !box || Date.now() - userScrolledAt < 4000) return;
    const el = box.querySelector<HTMLElement>(`[data-i="${i}"]`);
    const far = Math.abs(i - lastActive) > 3;
    lastActive = i;
    if (el) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: far ? 'instant' : 'smooth' });
  });

  function seek(t: number) {
    userScrolledAt = 0;
    if (onseek === null) return;
    if (onseek) return onseek(t / 1000);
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
      <button data-i={i} class="line" class:on={i === active} class:past={i < active} class:gap={!l.text} onclick={() => seek(l.t)}>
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
