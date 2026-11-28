<script lang="ts">
  import { onMount } from 'svelte';
  import { api, type Mix } from '../lib/server';
  import { router } from '../lib/router.svelte';
  import { describe, presetRules, PRESETS } from '../lib/mixes';
  import { mixRadio, playMix, playRules } from '../lib/actions';
  import MixCard from '../lib/ui/MixCard.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  let mixes = $state<Mix[] | null>(null);
  let error = $state<string | null>(null);

  onMount(async () => {
    try {
      mixes = (await api.get<{ mixes: Mix[] }>('/mixes')).mixes;
    } catch (e) {
      error = (e as Error).message;
    }
  });
</script>

<div class="page-head">
  <div>
    <h1>Mixes</h1>
    <p class="muted lede">Playlists made from a few choices, picked fresh every time you play them. Turn any of them into a radio that never runs out.</p>
  </div>
  <a class="btn primary" href="/mix/new" onclick={router.link}><Icon name="plus" /> New mix</a>
</div>

<section class="section">
  <h2>Quick mixes</h2>
  <div class="grid">
    {#each PRESETS as p (p.id)}
      <MixCard name={p.name} blurb={p.blurb} href="/mix/new?preset={p.id}" onclick={router.link} onplay={() => playRules(presetRules(p.id))} />
    {/each}
  </div>
</section>

<section class="section">
  <h2>Your mixes</h2>
  {#if error}
    <p class="notice error">{error}</p>
  {:else if !mixes}
    <div class="loading"></div>
  {:else if !mixes.length}
    <div class="empty card">
      <p>No mixes yet. Pick a few artists, genres or moods, say how adventurous you feel, and save it.</p>
      <a class="btn primary" href="/mix/new" onclick={router.link}>Make your first mix</a>
    </div>
  {:else}
    <div class="grid">
      {#each mixes as m (m.id)}
        <div>
          <MixCard name={m.name} blurb={describe(m.rules)} covers={m.covers} href="/mix/{m.id}" onclick={router.link} onplay={() => playMix(m.id)} />
          <button class="btn ghost small radio" onclick={() => mixRadio(m)}><Icon name="radio" /> Radio</button>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .lede {
    margin: 0.4rem 0 0;
    max-width: 60ch;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--grid-min, 170px), 1fr));
    gap: 1.4rem 1.1rem;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 2rem;
  }
  .empty p {
    margin: 0;
    max-width: 50ch;
  }
  .radio {
    margin-top: 0.25rem;
    padding-left: 0;
  }
</style>
