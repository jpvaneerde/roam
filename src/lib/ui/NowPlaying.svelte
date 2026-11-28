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

  let dragFrom = $state<number | null>(null);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (player.expanded = false)} />

{#if t}
  <div class="np" role="dialog" aria-modal="true" aria-label="Now playing">
    {#if backdrop && t.thumb}
      <div class="backdrop" style:background-image="url(&quot;{art(t.thumb, 300)}&quot;)" aria-hidden="true"></div>
    {/if}
    <header>
      <button class="btn ghost" onclick={() => (player.expanded = false)} aria-label="Close"><Icon name="down" size="1.4em" /></button>
      <span class="muted hdr-label">{side === 'queue' ? 'Queue' : side === 'lyrics' ? 'Lyrics' : player.radio ? player.radio.label : 'Now playing'}</span>
      <span class="side-btns">
        {#if lyricsOn}
          <button class="btn ghost queue-toggle" class:on={side === 'lyrics'} onclick={() => toggleSide('lyrics')} aria-pressed={side === 'lyrics'} aria-label="Lyrics" title="Lyrics"><Icon name="mic" size="1.3em" /></button>
        {/if}
        <button class="btn ghost queue-toggle" class:on={side === 'queue'} onclick={() => toggleSide('queue')} aria-pressed={side === 'queue'} aria-label="Queue" title="Queue"><Icon name="queue" size="1.3em" /></button>
      </span>
    </header>

    <div class="body" class:queue-open={!!side}>
      <section class="stage">
        <div class="visual">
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
            <span class="badge muted">{infoText}</span>
            <Volume />
          </div>
          {#if player.error}<p class="notice error">{player.error}</p>{/if}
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
              draggable="true"
              ondragstart={() => (dragFrom = i)}
              ondragover={(e) => e.preventDefault()}
              ondrop={() => {
                if (dragFrom !== null) player.move(dragFrom, i);
                dragFrom = null;
              }}>
              <span class="grip muted" aria-hidden="true"><Icon name="grip" /></span>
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
</style>
