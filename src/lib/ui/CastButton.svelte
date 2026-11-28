<script lang="ts">
  // One button for every way to send the sound elsewhere: Google Cast (Chrome),
  // AirPlay (Safari), or the browser's own Remote Playback.
  import { cast } from '../cast.svelte';
  import { outputs, promptRemote, showAirPlay } from '../outputs.svelte';
  import { player } from '../player.svelte';
  import { session } from '../session.svelte';
  import Icon from './Icon.svelte';

  let { size = '1.2em', label = false }: { size?: string; label?: boolean } = $props();

  const enabled = $derived(session.site?.features.cast !== false);
  const kind = $derived(cast.supported && (cast.available || cast.active) ? 'cast' : outputs.airplayAvailable ? 'airplay' : outputs.remoteAvailable ? 'remote' : null);
  const on = $derived(cast.active || outputs.airplayActive || outputs.remoteActive);
  const title = $derived(
    cast.active ? `Playing on ${cast.device}. Tap to stop casting.` : outputs.airplayActive ? 'Playing over AirPlay' : kind === 'airplay' ? 'AirPlay' : 'Cast to a speaker or TV',
  );

  function click() {
    if (kind === 'cast') {
      if (cast.active) cast.stop();
      else void cast.choose();
    } else if (kind === 'airplay') {
      showAirPlay(player.audioElement);
    } else if (kind === 'remote') {
      promptRemote(player.audioElement)?.catch(() => {});
    }
  }
</script>

{#if enabled && (kind || on)}
  <button class="btn ghost small cast" class:on class:busy={cast.connecting} onclick={click} aria-label={title} {title}>
    <Icon name={kind === 'airplay' ? 'airplay' : 'cast'} {size} />
    {#if label}<span>{cast.active ? cast.device : outputs.airplayActive ? 'AirPlay' : kind === 'airplay' ? 'AirPlay' : 'Cast'}</span>{/if}
  </button>
{/if}

<style>
  .cast.on {
    color: var(--accent-2);
  }
  .busy {
    animation: blink 1s ease-in-out infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0.4;
    }
  }
</style>
