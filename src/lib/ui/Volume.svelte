<script lang="ts">
  import { player } from '../player.svelte';
  import Icon from './Icon.svelte';
  const level = $derived(player.muted ? 0 : player.volume);
</script>

<div class="vol">
  <button class="btn ghost small" aria-label={player.muted ? 'Unmute' : 'Mute'} onclick={() => player.toggleMute()}><Icon name={level ? 'volume' : 'mute'} /></button>
  <input type="range" min="0" max="1" step="0.02" value={level} style:--pct="{level * 100}%" aria-label="Volume" oninput={(e) => player.setVolume(Number(e.currentTarget.value))} />
</div>

<style>
  .vol {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }
  input {
    width: 96px;
    -webkit-appearance: none;
    appearance: none;
    height: 16px;
    background: transparent;
    cursor: pointer;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--text) var(--pct), var(--line) var(--pct));
  }
  input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--text) var(--pct), var(--line) var(--pct));
  }
  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -4px;
    border-radius: 50%;
    background: var(--text);
  }
  input::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 0;
    border-radius: 50%;
    background: var(--text);
  }
</style>
