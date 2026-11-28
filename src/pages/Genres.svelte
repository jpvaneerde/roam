<script lang="ts">
  import { untrack } from 'svelte';
  import type { FilterOptions } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { router } from '../lib/router.svelte';
  import { filterOptions, hue } from '../lib/filters';
  import { genreRadio, moodRadio } from '../lib/actions';
  import { session } from '../lib/session.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  const radios = $derived(session.site?.features.mixes !== false);

  let opts = $state<FilterOptions | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    const lib = libraries.current;
    if (lib) untrack(() => filterOptions('album', lib).then((o) => (opts = o)).catch((e) => (error = e.message)));
  });

  const href = (field: string, v: string | number) => `/albums?${field}=${encodeURIComponent(String(v))}`;
</script>

<div class="page-head"><h1>Genres & more</h1></div>

{#if error}
  <p class="notice error">{error}</p>
{:else if !opts}
  <div class="loading"></div>
{:else}
  <section class="section">
    <h2>Genres</h2>
    {#if !opts.genre.length}<p class="muted">Plex has no genres for this library.</p>{/if}
    <div class="tiles">
      {#each opts.genre as g (g)}
        <div class="tile-wrap">
          <a class="tile" href={href('genre', g)} onclick={router.link} style:--h={hue(g)}>{g}</a>
          {#if radios}<button class="radio" onclick={() => genreRadio(g)} aria-label="{g} radio" title="{g} radio"><Icon name="radio" /></button>{/if}
        </div>
      {/each}
    </div>
  </section>

  {#if opts.decade.length}
    <section class="section">
      <h2>Decades</h2>
      <div class="tiles small">
        {#each opts.decade as d (d)}
          <a class="tile" href={href('decade', d)} onclick={router.link} style:--h={(d / 10) * 37}>{d}s</a>
        {/each}
      </div>
    </section>
  {/if}

  {#each [['style', 'Styles'], ['mood', 'Moods'], ['label', 'Labels'], ['country', 'Countries']] as [field, title] (field)}
    {@const values = opts[field as 'style' | 'mood' | 'label' | 'country']}
    {#if values.length}
      <section class="section">
        <h2>{title}</h2>
        <div class="chips">
          {#each values as v (v)}
            <a class="chip" href={href(field, v)} onclick={router.link}>{v}</a>
            {#if field === 'mood' && radios}<button class="chip-radio" onclick={() => moodRadio(v)} aria-label="{v} radio" title="{v} radio"><Icon name="radio" size="1em" /></button>{/if}
          {/each}
        </div>
      </section>
    {/if}
  {/each}
{/if}

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 0.75rem;
  }
  .tiles.small {
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  }
  .tile {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: flex-end;
    min-height: 88px;
    padding: 0.8rem 1rem;
    border-radius: 14px;
    font-weight: 800;
    font-size: 1.1rem;
    color: #fff;
    text-decoration: none;
    background: linear-gradient(135deg, hsl(var(--h) 65% 45%), hsl(calc(var(--h) + 40) 70% 30%));
    box-shadow: var(--shadow);
    transition: transform 0.12s;
  }
  .small .tile {
    min-height: 64px;
  }
  /* A record peeking out of the corner. */
  .tile::after {
    content: '';
    position: absolute;
    right: -22px;
    top: -22px;
    width: 76px;
    height: 76px;
    border-radius: 50%;
    background:
      radial-gradient(circle, rgba(255, 255, 255, 0.25) 0 14%, transparent 15%),
      repeating-radial-gradient(circle, rgba(0, 0, 0, 0.35) 0 2px, rgba(0, 0, 0, 0.2) 2px 3px);
    opacity: 0.6;
  }
  .tile-wrap {
    position: relative;
  }
  .tile-wrap .tile {
    height: 100%;
  }
  .radio {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 2.2em;
    height: 2.2em;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.35);
    color: #fff;
    opacity: 0;
    transition: opacity 0.15s;
  }
  .tile-wrap:hover .radio,
  .radio:focus-visible {
    opacity: 1;
  }
  @media (hover: none) {
    .radio {
      opacity: 1;
    }
  }
  .chip-radio {
    margin-left: -0.5rem;
    padding: 0 0.4rem;
    color: var(--muted);
  }
  .chip-radio:hover {
    color: var(--accent-2);
  }
  .tile:hover {
    transform: translateY(-2px);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chip {
    font-weight: 700;
    font-size: 0.9rem;
    padding: 0.35em 0.85em;
    border-radius: 999px;
    background: var(--card);
    border: 1px solid var(--line);
    color: var(--text);
    text-decoration: none;
  }
  .chip:hover {
    border-color: var(--accent);
  }
</style>
