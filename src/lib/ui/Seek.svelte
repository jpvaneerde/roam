<script lang="ts">
  import { time } from '../server';
  import { player } from '../player.svelte';

  let { compact = false }: { compact?: boolean } = $props();
  let dragging = $state<number | null>(null);
  const shown = $derived(dragging ?? player.position);
  const pct = $derived(player.duration ? Math.min(100, (shown / player.duration) * 100) : 0);
</script>

<div class="seek" class:compact>
  {#if !compact}<span class="t tabular muted">{time(shown * 1000)}</span>{/if}
  <input
    type="range"
    min="0"
    max={player.duration || 1}
    step="0.5"
    value={shown}
    style:--pct="{pct}%"
    aria-label="Position"
    aria-valuetext="{time(shown * 1000)} of {time(player.duration * 1000)}"
    disabled={!player.current}
    oninput={(e) => (dragging = Number(e.currentTarget.value))}
    onchange={(e) => {
      player.seek(Number(e.currentTarget.value));
      dragging = null;
    }} />
  {#if !compact}<span class="t tabular muted">{time(player.duration * 1000)}</span>{/if}
</div>

<style>
  .seek {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
  }
  .t {
    font-size: 0.75rem;
    min-width: 3.2em;
    text-align: center;
  }
  input {
    flex: 1;
    -webkit-appearance: none;
    appearance: none;
    height: 18px;
    background: transparent;
    margin: 0;
    cursor: pointer;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--accent) var(--pct), var(--line) var(--pct));
  }
  input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--accent) var(--pct), var(--line) var(--pct));
  }
  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -4px;
    border-radius: 50%;
    background: var(--text);
    opacity: 0;
    transition: opacity 0.15s;
  }
  input::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 0;
    border-radius: 50%;
    background: var(--text);
    opacity: 0;
  }
  .seek:hover input::-webkit-slider-thumb,
  input:focus-visible::-webkit-slider-thumb {
    opacity: 1;
  }
  .seek:hover input::-moz-range-thumb {
    opacity: 1;
  }
  .compact input {
    height: 4px;
  }
</style>
