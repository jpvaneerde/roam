<script lang="ts">
  import { live } from '../live.svelte';
  import { jam } from '../jam.svelte';
  import { player } from '../player.svelte';
  import { art } from '../server';
  import Controls from './Controls.svelte';
  import Seek from './Seek.svelte';
  import Volume from './Volume.svelte';
  import Icon from './Icon.svelte';
  import { session } from '../session.svelte';
  import { cast } from '../cast.svelte';
  import { jplayers } from '../jplayer.svelte';
  import CastButton from './CastButton.svelte';
  import { swipe } from '../gestures';

  let shift = $state(0);

  const t = $derived(player.current);
</script>

{#if t}
  <div
    class="bar"
    role="region"
    aria-label="Player"
    use:swipe={{
      left: () => player.nextTrack(),
      right: () => player.prevTrack(),
      up: () => (player.expanded = true),
      move: (dx) => (shift = dx),
      end: () => (shift = 0),
    }}>
    <div class="progress-line" style:width="{player.duration ? (player.position / player.duration) * 100 : 0}%"></div>
    <div class="now" style:transform={shift ? `translateX(${shift * 0.4}px)` : undefined} style:opacity={shift ? 1 - Math.min(0.6, Math.abs(shift) / 300) : undefined}>
      <button class="disc" class:spin={player.playing} onclick={() => (player.expanded = true)} aria-label="Open now playing">
        <span class="label" style:background-image={t.thumb ? `url("${art(t.thumb, 64)}")` : undefined}></span>
      </button>
      <button class="text" onclick={() => (player.expanded = true)}>
        <span class="title">{t.title}</span>
        <span class="artist muted">{#if player.blocked}<span class="on-air">Tap ▶ to start the sound</span>{' · '}{/if}{#if live.myJam && (jam.playsHere || jam.remoteHere)}<span class="on-air"><Icon name="jam" size="0.95em" /> {live.myJam.name}{live.myJam.output.kind === 'jplayer' ? ` on ${live.myJam.output.name}` : ''}</span>{' · '}{:else if jplayers.active}<span class="on-air"><Icon name="speaker" size="0.95em" /> {jplayers.active.name}</span>{' · '}{:else if cast.active}<span class="on-air"><Icon name="cast" size="0.95em" /> {cast.device}</span>{' · '}{/if}{#if player.radio}<span class="on-air"><Icon name="radio" size="0.95em" /> {player.radio.label}</span>{' · '}{/if}{t.artist}</span>
      </button>
      {#if player.error}<span class="err" title={player.error}>!</span>{/if}
    </div>
    <div class="middle">
      <Controls />
      <Seek />
    </div>
    <div class="right">
      <CastButton />
      <Volume />
      {#if session.site?.features.lyrics !== false}
        <button class="btn ghost small" aria-label="Lyrics" title="Lyrics" onclick={() => ((player.openSide = 'lyrics'), (player.expanded = true))}><Icon name="mic" /></button>
      {/if}
      <button class="btn ghost small" aria-label="Queue" title="Queue" onclick={() => ((player.openSide = 'queue'), (player.expanded = true))}><Icon name="queue" /></button>
    </div>
    <button class="mobile-play" aria-label={player.playing ? 'Pause' : 'Play'} onclick={() => player.toggle()}>
      <Icon name={player.playing ? 'pause' : 'play'} size="1.5em" />
    </button>
    <button class="mobile-next" aria-label="Next" onclick={() => player.nextTrack()} disabled={!player.hasNext}><Icon name="next" /></button>
  </div>
{/if}


<style>
  .bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 20;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr);
    align-items: center;
    gap: 1rem;
    padding: 0.6rem 1rem calc(0.6rem + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--bg-2) 88%, transparent);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    border-top: 1px solid var(--line);
  }
  .progress-line {
    display: none;
  }
  .now {
    touch-action: pan-y;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }
  .disc {
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    background:
      repeating-radial-gradient(circle at 50% 50%, transparent 0 1.5px, var(--vinyl-groove) 1.5px 2.5px),
      radial-gradient(circle at 50% 50%, #1d2130 0 33%, var(--vinyl) 34% 100%);
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5), 0 4px 10px rgba(0, 0, 0, 0.35);
    display: grid;
    place-items: center;
    animation: spin 1.8s linear infinite paused;
  }
  .disc.spin {
    animation-play-state: running;
  }
  .label {
    width: 46%;
    height: 46%;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, var(--accent-2), var(--accent) 55%, var(--accent-deep));
    background-size: cover;
    background-position: center;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    text-align: left;
  }
  .title,
  .artist {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title {
    font-weight: 700;
  }
  .artist {
    font-size: 0.85rem;
  }
  .on-air {
    color: var(--accent-2);
    font-weight: 700;
  }
  .err {
    flex: none;
    width: 1.4em;
    height: 1.4em;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-weight: 900;
    background: var(--danger);
    color: #fff;
  }
  .middle {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }
  .right {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 0.25rem;
  }
  .mobile-play,
  .mobile-next {
    display: none;
  }
  @media (max-width: 760px) {
    .bar {
      grid-template-columns: minmax(0, 1fr) auto auto;
      gap: 0.25rem;
      padding: 0.5rem 0.6rem;
      bottom: calc(var(--tabbar-h, 0px));
      border-top: 0;
      margin: 0 0.4rem 0.4rem;
      border-radius: 14px;
      background: var(--bg-2);
      box-shadow: var(--shadow);
      border: 1px solid var(--line);
      overflow: hidden;
    }
    .middle,
    .right {
      display: none;
    }
    .mobile-play,
    .mobile-next {
      display: grid;
      place-items: center;
      width: 2.6em;
      height: 2.6em;
      border-radius: 50%;
    }
    .disc {
      width: 42px;
      height: 42px;
    }
    .progress-line {
      display: block;
      position: absolute;
      left: 0;
      bottom: 0;
      height: 2px;
      background: var(--accent);
    }
  }
</style>
