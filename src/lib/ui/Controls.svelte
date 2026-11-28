<script lang="ts">
  import { player } from '../player.svelte';
  import Icon from './Icon.svelte';

  let { big = false, extras = true }: { big?: boolean; extras?: boolean } = $props();
  const repeatLabel = $derived({ off: 'Repeat: off', all: 'Repeat: all', one: 'Repeat: this track' }[player.repeat]);
</script>

<div class="controls" class:big>
  {#if extras}
    <button class="ctl side" class:on={player.shuffle} aria-pressed={player.shuffle} aria-label="Shuffle" title="Shuffle" onclick={() => player.setShuffle(!player.shuffle)}>
      <Icon name="shuffle" />
    </button>
  {/if}
  <button class="ctl" aria-label="Previous" title="Previous" onclick={() => player.prevTrack()} disabled={!player.current}><Icon name="prev" /></button>
  <button class="ctl main" class:busy={player.buffering && player.playing} aria-label={player.playing ? 'Pause' : 'Play'} onclick={() => player.toggle()} disabled={!player.current}>
    <Icon name={player.playing ? 'pause' : 'play'} size={big ? '1.9em' : '1.4em'} />
  </button>
  <button class="ctl" aria-label="Next" title="Next" onclick={() => player.nextTrack()} disabled={!player.hasNext}><Icon name="next" /></button>
  {#if extras}
    <button class="ctl side" class:on={player.repeat !== 'off'} aria-label={repeatLabel} title={player.radio ? 'A radio never ends' : repeatLabel} onclick={() => player.cycleRepeat()} disabled={!!player.radio}>
      <Icon name="repeat" />
      {#if player.repeat === 'one'}<span class="one">1</span>{/if}
    </button>
  {/if}
</div>

<style>
  .controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
  }
  .big {
    gap: 1.4rem;
    font-size: 1.35rem;
  }
  .ctl {
    position: relative;
    display: grid;
    place-items: center;
    width: 2.2em;
    height: 2.2em;
    border-radius: 50%;
    color: var(--text);
  }
  .ctl:not(:disabled):hover {
    background: var(--card-hover);
  }
  .side {
    color: var(--muted);
  }
  .side.on {
    color: var(--accent-2);
  }
  .one {
    position: absolute;
    font-size: 0.55em;
    font-weight: 900;
    right: 0.25em;
    bottom: 0.2em;
  }
  .main {
    width: 2.7em;
    height: 2.7em;
    background: var(--accent);
    color: var(--accent-ink);
  }
  .main:not(:disabled):hover {
    background: var(--accent-2);
  }
  .busy {
    animation: pulse 1s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.65;
    }
  }
</style>
