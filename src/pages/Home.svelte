<script lang="ts">
  import { untrack } from 'svelte';
  import { api, qs, type Album } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { session } from '../lib/session.svelte';
  import { router } from '../lib/router.svelte';
  import { shuffleLibrary } from '../lib/actions';
  import AlbumGrid from '../lib/ui/AlbumGrid.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import { filterOptions, hue } from '../lib/filters';
  import { describe, presetRules, PRESETS } from '../lib/mixes';
  import { playMix, playRules } from '../lib/actions';
  import MixCard from '../lib/ui/MixCard.svelte';
  import PeopleShelf from '../lib/ui/PeopleShelf.svelte';
  import { live } from '../lib/live.svelte';
  import type { Mix } from '../lib/server';

  let data = $state<{ recentlyAdded: Album[]; recentlyPlayed: Album[] } | null>(null);
  let error = $state<string | null>(null);
  let genres = $state<string[]>([]);
  let mixes = $state<Mix[]>([]);
  const mixesOn = $derived(session.site?.features.mixes !== false);
  $effect(() => {
    if (mixesOn) untrack(() => api.get<{ mixes: Mix[] }>('/mixes').then((r) => (mixes = r.mixes)).catch(() => {}));
  });

  $effect(() => {
    const lib = libraries.current;
    if (!lib) return;
    untrack(() => api
      .get<{ recentlyAdded: Album[]; recentlyPlayed: Album[] }>(`/home${qs({ lib })}`)
      .then((r) => (data = r))
      .catch((e) => (error = e.message)));
    untrack(() => filterOptions('album', lib).then((o) => (genres = o.genre)).catch(() => {}));
  });

  const hour = new Date().getHours();
  const greeting = hour < 6 ? 'Late night listening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
</script>

<div class="page-head">
  <div>
    <h1>{greeting}, {session.user?.name.split(' ')[0]}</h1>
  </div>
  <div class="row-gap">
    {#if session.site?.social?.enabled}
      <a class="btn" href={live.myJam ? `/jam/${live.myJam.id}` : '/jam'} onclick={router.link}><Icon name="jam" /> {live.myJam ? live.myJam.name : 'Start a jam'}</a>
    {/if}
    <button class="btn primary" onclick={shuffleLibrary}><Icon name="shuffle" /> Shuffle everything</button>
  </div>
</div>

{#if session.prefs?.savedViews.length}
  <nav class="views" aria-label="Saved views">
    {#each session.prefs.savedViews as v (v.name)}
      <a href={v.path} onclick={router.link} class="view"><Icon name="bookmark" size="1em" /> {v.name}</a>
    {/each}
  </nav>
{/if}

<PeopleShelf />

{#if error}
  <p class="notice error">{error}</p>
{:else if !data}
  <div class="loading"></div>
{:else}
  {#if data.recentlyPlayed.length}
    <section class="section">
      <h2>Recently played</h2>
      <AlbumGrid albums={data.recentlyPlayed} row />
    </section>
  {/if}
  {#if mixesOn}
    <section class="section">
      <div class="section-head">
        <h2>Mixes</h2>
        <a href="/mixes" onclick={router.link}>All mixes</a>
      </div>
      <div class="mixes">
        {#each mixes.slice(0, 8) as m (m.id)}
          <MixCard name={m.name} blurb={describe(m.rules)} covers={m.covers} href="/mix/{m.id}" onclick={router.link} onplay={() => playMix(m.id)} />
        {/each}
        {#each PRESETS.slice(0, Math.max(0, 6 - mixes.length)) as p (p.id)}
          <MixCard name={p.name} blurb={p.blurb} href="/mix/new?preset={p.id}" onclick={router.link} onplay={() => playRules(presetRules(p.id))} />
        {/each}
      </div>
    </section>
  {/if}
  <nav class="more-links">
    {#if session.site?.features.browseSongs !== false}<a href="/songs" onclick={router.link}><Icon name="song" /> All songs</a>{/if}
    {#if session.site?.features.genres !== false}<a href="/genres" onclick={router.link}><Icon name="tag" /> Genres & decades</a>{/if}
  </nav>
  {#if genres.length && session.site?.features.genres !== false}
    <section class="section">
      <div class="section-head">
        <h2>Genres</h2>
        <a href="/genres" onclick={router.link}>All genres</a>
      </div>
      <div class="genres">
        {#each genres.slice(0, 14) as g (g)}
          <a href="/albums?genre={encodeURIComponent(g)}" onclick={router.link} style:--h={hue(g)}>{g}</a>
        {/each}
      </div>
    </section>
  {/if}
  <section class="section">
    <div class="section-head">
      <h2>Recently added</h2>
      <a href="/albums" onclick={router.link}>All albums</a>
    </div>
    {#if data.recentlyAdded.length}
      <AlbumGrid albums={data.recentlyAdded} />
    {:else}
      <p class="empty">No albums in this library yet.</p>
    {/if}
  </section>
{/if}

<style>
  .views {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: -0.25rem 0 0.5rem;
  }
  .view {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.45em 0.9em;
    border-radius: 10px;
    background: var(--card);
    border: 1px solid var(--line);
    color: var(--text);
    font-weight: 700;
    text-decoration: none;
  }
  .view:hover {
    border-color: var(--accent);
  }
  .mixes {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: var(--grid-min, 170px);
    gap: 1.1rem;
    overflow-x: auto;
    padding-bottom: 0.5rem;
  }
  .more-links {
    display: none;
    gap: 0.5rem;
  }
  .more-links a {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.5em 0.9em;
    border-radius: 10px;
    background: var(--card);
    border: 1px solid var(--line);
    color: var(--text);
    font-weight: 700;
    text-decoration: none;
  }
  @media (max-width: 760px) {
    .more-links {
      display: flex;
    }
  }
  .genres {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .genres a {
    padding: 0.5em 1em;
    border-radius: 10px;
    font-weight: 800;
    color: #fff;
    text-decoration: none;
    background: linear-gradient(135deg, hsl(var(--h) 65% 45%), hsl(calc(var(--h) + 40) 70% 30%));
  }
</style>
