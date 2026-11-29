<script lang="ts">
  import { player } from '../player.svelte';
  import { router } from '../router.svelte';
  import { session } from '../session.svelte';
  import { art, time } from '../server';
  import Record from './Record.svelte';
  import Cover from './Cover.svelte';
  import Controls from './Controls.svelte';
  import Seek from './Seek.svelte';
  import Volume from './Volume.svelte';
  import Icon from './Icon.svelte';
  import LyricsPanel from './LyricsPanel.svelte';
  import CastButton from './CastButton.svelte';
  import { cast } from '../cast.svelte';
  import { jplayers } from '../jplayer.svelte';
  import { outputs, IOS } from '../outputs.svelte';
  import { swipe } from '../gestures';

  let drop = $state(0); // swipe-down distance
  let slide = $state(0); // swipe-sideways distance on the record
  let sleepOpen = $state(false);
  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(t);
  });
  const sleepLeft = $derived(player.sleep?.until ? Math.max(1, Math.round((player.sleep.until - now) / 60_000)) : null);
  function setSleep(v: number | 'track' | null) {
    player.setSleep(v);
    sleepOpen = false;
  }

  // Dragging a queue row by its grip (works with fingers too).
  let drag = $state<{ from: number; to: number; dy: number; h: number; y0: number } | null>(null);
  function grip(e: PointerEvent, i: number) {
    const row = (e.currentTarget as HTMLElement).closest('li')!;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { from: i, to: i, dy: 0, h: row.offsetHeight, y0: e.clientY };
    e.preventDefault();
  }
  function gripMove(e: PointerEvent) {
    if (!drag) return;
    const dy = e.clientY - drag.y0;
    drag.dy = dy;
    drag.to = Math.max(0, Math.min(player.queue.length - 1, drag.from + Math.round(dy / drag.h)));
  }
  function gripEnd() {
    if (drag && drag.to !== drag.from) player.move(drag.from, drag.to);
    drag = null;
  }

  const t = $derived(player.current);
  const turntable = $derived(session.site?.features.turntable !== false && session.prefs?.nowPlaying !== 'cover');
  const backdrop = $derived(session.prefs?.backdrop !== false);
  const lyricsOn = $derived(session.site?.features.lyrics !== false);
  // What's beside the turntable: the queue, the lyrics, or nothing.
  let side = $state<'queue' | 'lyrics' | null>(player.openSide ?? (session.prefs?.lyricsOpen && session.site?.features.lyrics !== false ? 'lyrics' : null));
  player.openSide = null;
  const toggleSide = (what: 'queue' | 'lyrics') => (side = side === what ? null : what);

  const infoText = $derived.by(() => {
    const i = player.info;
    if (!i) return '';
    const codec = (i.codec ?? '').toUpperCase();
    if (i.mode === 'direct') return `${codec}${i.bitrate ? ` · ${i.bitrate} kbps` : ''} · original`;
    return `${codec} ${i.bitrate} kbps · from ${(i.sourceCodec ?? '?').toUpperCase()}`;
  });

  function go(path: string) {
    player.expanded = false;
    router.go(path);
  }

</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (player.expanded = false)} />

{#if t}
  <div
    class="np"
    role="dialog"
    aria-modal="true"
    aria-label="Now playing"
    style:transform={drop > 0 ? `translateY(${drop}px)` : undefined}
    style:transition={drop ? 'none' : undefined}>
    {#if backdrop && t.thumb}
      <div class="backdrop" style:background-image="url(&quot;{art(t.thumb, 300)}&quot;)" aria-hidden="true"></div>
    {/if}
    <header
      use:swipe={{ down: () => (player.expanded = false), move: (_dx, dy) => (drop = Math.max(0, dy)), end: () => (drop = 0) }}>
      <button class="btn ghost" onclick={() => (player.expanded = false)} aria-label="Close"><Icon name="down" size="1.4em" /></button>
      <span class="muted hdr-label">{side === 'queue' ? 'Queue' : side === 'lyrics' ? 'Lyrics' : player.radio ? player.radio.label : 'Now playing'}</span>
      <span class="side-btns">
        <button class="btn ghost queue-toggle" class:on={!!player.sleep} onclick={() => (sleepOpen = !sleepOpen)} aria-label="Sleep timer" title={player.sleep ? (player.sleep.endOfTrack ? 'Stops after this song' : `Stops in ${sleepLeft} min`) : 'Sleep timer'}>
          <Icon name="moon" size="1.2em" />{#if sleepLeft}<span class="sleep-left">{sleepLeft}′</span>{/if}
        </button>
        <CastButton size="1.3em" />
        {#if lyricsOn}
          <button class="btn ghost queue-toggle" class:on={side === 'lyrics'} onclick={() => toggleSide('lyrics')} aria-pressed={side === 'lyrics'} aria-label="Lyrics" title="Lyrics"><Icon name="mic" size="1.3em" /></button>
        {/if}
        <button class="btn ghost queue-toggle" class:on={side === 'queue'} onclick={() => toggleSide('queue')} aria-pressed={side === 'queue'} aria-label="Queue" title="Queue"><Icon name="queue" size="1.3em" /></button>
      </span>
    </header>

    {#if sleepOpen}
      <button class="scrim" aria-label="Close" onclick={() => (sleepOpen = false)}></button>
      <div class="sleep card" role="menu" aria-label="Sleep timer">
        <div class="sheet-title">Stop playing…</div>
        {#each [15, 30, 45, 60, 90] as m (m)}<button role="menuitem" onclick={() => setSleep(m)}>In {m} minutes</button>{/each}
        <button role="menuitem" onclick={() => setSleep('track')}>After this song</button>
        {#if player.sleep}<button role="menuitem" class="off" onclick={() => setSleep(null)}>Turn the timer off</button>{/if}
      </div>
    {/if}

    <div class="body" class:queue-open={!!side}>
      <section class="stage">
        <div
          class="visual"
          style:transform={slide ? `translateX(${slide * 0.5}px) rotate(${slide * 0.02}deg)` : undefined}
          use:swipe={{
            left: () => player.nextTrack(),
            right: () => player.prevTrack(),
            down: () => (player.expanded = false),
            move: (dx, dy) => {
              slide = dx;
              drop = Math.max(0, dy);
            },
            end: () => {
              slide = 0;
              drop = 0;
            },
          }}>
          {#if turntable}
            <Record spinning={player.playing} cover={art(t.thumb, 300)} size="min(420px, 62vw, 46vh)" />
          {:else}
            <div class="big-cover"><Cover thumb={t.thumb} size={600} alt="{t.album} cover" /></div>
          {/if}
        </div>
        <div class="meta">
          <h1>{t.title}</h1>
          <p class="who">
            {#if t.artistId}<a href="/artist/{t.artistId}" onclick={(e) => (e.preventDefault(), go(`/artist/${t.artistId}`))}>{t.artist}</a>{:else}{t.artist}{/if}
            {#if t.album}
              <span class="muted"> · </span>
              {#if t.albumId}<a class="muted" href="/album/{t.albumId}" onclick={(e) => (e.preventDefault(), go(`/album/${t.albumId}`))}>{t.album}</a>{:else}<span class="muted">{t.album}</span>{/if}
            {/if}
          </p>
        </div>
        <div class="transport">
          <Seek />
          <Controls big />
          <div class="under">
            <span class="badge muted">{jplayers.active ? `Playing on ${jplayers.active.name}` : cast.active ? `Playing on ${cast.device}` : outputs.airplayActive ? 'Playing over AirPlay' : infoText}</span>
            {#if !IOS || cast.active || jplayers.active}<Volume />{/if}
          </div>
          {#if player.blocked}<button class="notice tap" onclick={() => player.play()}>▶ Tap to start the sound here<small class="muted">Your browser waits for a tap before it plays by itself.</small></button>{:else if player.error}<p class="notice error">{player.error}</p>{/if}
        </div>
      </section>

      {#if side === 'lyrics'}
        <section class="queue lyrics-side" aria-label="Lyrics"><LyricsPanel /></section>
      {:else if side === 'queue'}
      <section class="queue" aria-label="Queue">
        <div class="qhead">
          <h2>Up next</h2>
          <button class="btn small ghost" onclick={() => player.clear()}>Clear</button>
        </div>
        {#if player.radio}
          <p class="radio-note"><Icon name="radio" /> <span><strong>{player.radio.label}</strong> keeps adding songs as you listen.</span> <button class="btn small" onclick={() => player.stopRadio()}>Stop radio</button></p>
        {/if}
        <ol>
          {#each player.queue as q, i (q.id + ':' + i)}
            <li
              class:on={i === player.index}
              class:played={i < player.index}
              class:dragging={drag?.from === i}
              style:transform={drag?.from === i ? `translateY(${drag.dy}px)` : drag && i !== drag.from && ((i > drag.from && i <= drag.to) || (i < drag.from && i >= drag.to)) ? `translateY(${i > drag.from ? -drag.h : drag.h}px)` : undefined}>
              <span class="grip muted" role="button" tabindex="-1" aria-label="Drag to move" onpointerdown={(e) => grip(e, i)} onpointermove={gripMove} onpointerup={gripEnd} onpointercancel={gripEnd}><Icon name="grip" /></span>
              <button class="qhit" onclick={() => player.jump(i)}>
                <span class="qt">{q.title}</span>
                <span class="qa muted">{q.artist}</span>
              </button>
              <span class="muted tabular small">{time(q.duration)}</span>
              <span class="qbtns">
                <button class="btn ghost small" aria-label="Move up" onclick={() => player.move(i, i - 1)} disabled={i === 0}><Icon name="up" /></button>
                <button class="btn ghost small" aria-label="Remove" onclick={() => player.removeAt(i)}><Icon name="close" /></button>
              </span>
            </li>
          {/each}
        </ol>
      </section>
      {/if}
    </div>
  </div>
{/if}

<style>
  .np {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: var(--bg);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: rise 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes rise {
    from {
      transform: translateY(30px);
      opacity: 0;
    }
  }
  .backdrop {
    position: absolute;
    inset: -60px;
    background-size: cover;
    background-position: center;
    filter: blur(60px) saturate(1.4);
    opacity: 0.35;
    pointer-events: none;
  }
  :global(body.light) .backdrop {
    opacity: 0.25;
  }
  header {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(0.75rem + env(safe-area-inset-top)) 1rem 0.5rem;
  }
  .hdr-label {
    font-size: 0.85rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .small {
    font-size: 0.85rem;
  }
  .queue-toggle.on {
    color: var(--accent-2);
  }
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    max-width: 1300px;
    width: 100%;
    margin: 0 auto;
  }
  .body.queue-open {
    grid-template-columns: minmax(0, 1.2fr) minmax(320px, 1fr);
  }
  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.5rem;
    padding: 1rem 1.5rem calc(2rem + env(safe-area-inset-bottom));
    min-height: 0;
  }
  .visual {
    display: flex;
    justify-content: center;
  }
  .big-cover {
    width: min(440px, 80vw, 48vh);
  }
  .meta {
    text-align: center;
    max-width: 640px;
  }
  h1 {
    font-size: clamp(1.4rem, 3vw, 2.2rem);
  }
  .who {
    margin: 0.4rem 0 0;
    font-size: 1.05rem;
  }
  .who a {
    color: var(--text);
    font-weight: 700;
    text-decoration: none;
  }
  .who a.muted {
    color: var(--muted);
    font-weight: 500;
  }
  .who a:hover {
    text-decoration: underline;
  }
  .transport {
    width: min(560px, 100%);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .under {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .badge {
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .queue {
    display: none;
    flex-direction: column;
    min-height: 0;
    padding: 0 1rem 1rem;
  }
  .queue-open .queue {
    display: flex;
  }
  .lyrics-side {
    padding: 0;
  }
  .side-btns {
    display: flex;
    gap: 0.25rem;
  }
  .qhead {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.5rem 0.5rem 0.75rem;
  }
  h2 {
    font-size: 1.2rem;
  }
  .radio-note {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0 0.5rem 0.75rem;
    padding: 0.6rem 0.75rem;
    border-radius: 10px;
    font-size: 0.85rem;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .radio-note span {
    flex: 1;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    flex: 1;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.2rem 0.4rem;
    border-radius: 10px;
  }
  li:hover {
    background: var(--card);
  }
  li.on {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  li.on .qt {
    color: var(--accent-2);
  }
  li.played {
    opacity: 0.55;
  }
  .grip {
    cursor: grab;
    touch-action: none;
    padding: 0.6rem 0.3rem;
  }
  li {
    transition: transform 0.15s;
  }
  li.dragging {
    transition: none;
    position: relative;
    z-index: 2;
    background: var(--bg-2);
    box-shadow: var(--shadow);
  }
  .sleep-left {
    font-size: 0.75rem;
    font-weight: 800;
    margin-left: 0.15rem;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: rgba(0, 0, 0, 0.45);
  }
  .sleep {
    position: absolute;
    right: 1rem;
    top: calc(3.5rem + env(safe-area-inset-top));
    z-index: 71;
    min-width: 230px;
    padding: 0.4rem;
    display: flex;
    flex-direction: column;
    background: var(--bg-2);
  }
  .sleep button {
    text-align: left;
    padding: 0.7em 0.85em;
    border-radius: 8px;
    font-weight: 600;
  }
  .sleep button:hover {
    background: var(--card-hover);
  }
  .sleep .off {
    color: var(--danger);
  }
  .sheet-title {
    font-weight: 800;
    padding: 0.4rem 0.85rem;
  }
  .visual {
    touch-action: pan-y;
    transition: transform 0.2s;
  }
  header {
    touch-action: none;
  }
  @media (max-width: 760px) {
    .sleep {
      left: 0;
      right: 0;
      top: auto;
      bottom: 0;
      position: fixed;
      border-radius: 18px 18px 0 0;
      padding-bottom: calc(0.75rem + env(safe-area-inset-bottom));
    }
    .sleep button {
      padding: 0.95em 0.9em;
      font-size: 1rem;
    }
    .transport :global(.controls.big) {
      font-size: 1.5rem;
    }
  }
  .qhit {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    text-align: left;
    padding: 0.35rem 0.25rem;
  }
  .qt,
  .qa {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .qt {
    font-weight: 600;
  }
  .qa {
    font-size: 0.8rem;
  }
  .qbtns {
    display: flex;
    opacity: 0;
  }
  li:hover .qbtns,
  li:focus-within .qbtns {
    opacity: 1;
  }
  @media (hover: none) {
    .qbtns {
      opacity: 1;
    }
  }
  @media (max-width: 860px) {
    .body.queue-open {
      grid-template-columns: minmax(0, 1fr);
    }
    .queue-open .stage {
      display: none;
    }
  }
  .tap {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    width: 100%;
    font: inherit;
    font-weight: 600;
    text-align: center;
    color: inherit;
    cursor: pointer;
    border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .tap small {
    font-weight: 400;
  }
</style>
