<script lang="ts">
  // A mix as a card: a mosaic of covers from its last picks.
  import { art } from '../server';
  import Icon from './Icon.svelte';

  let { name, blurb = '', covers = [], href, onclick, onplay }: { name: string; blurb?: string; covers?: string[]; href: string; onclick: (e: MouseEvent) => void; onplay?: () => void } = $props();
</script>

<div class="mix">
  <div class="frame">
    <a {href} {onclick} class="art" aria-label={name}>
      {#if covers.length >= 4}
        <div class="grid">{#each covers.slice(0, 4) as c (c)}<img src={art(c, 130)} alt="" loading="lazy" />{/each}</div>
      {:else if covers.length}
        <img class="one" src={art(covers[0], 260)} alt="" loading="lazy" />
      {:else}
        <div class="blank"><Icon name="spark" size="2.4em" /></div>
      {/if}
      <span class="badge"><Icon name="spark" size="0.9em" /> Mix</span>
    </a>
    {#if onplay}<button class="play" onclick={onplay} aria-label="Play {name}"><Icon name="play" size="1.3em" /></button>{/if}
  </div>
  <a {href} {onclick} class="title">{name}</a>
  {#if blurb}<div class="sub muted">{blurb}</div>{/if}
</div>

<style>
  .mix {
    min-width: 0;
  }
  .frame {
    position: relative;
  }
  .art {
    position: relative;
    display: block;
    aspect-ratio: 1;
    border-radius: var(--cover-radius, 8px);
    overflow: hidden;
    background: var(--bg-2);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.25);
    transition: transform 0.15s;
  }
  :global(body.covers-rounded) .art {
    --cover-radius: 18px;
  }
  :global(body.covers-record) .art {
    --cover-radius: 50%;
  }
  .art:hover {
    transform: translateY(-2px);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    width: 100%;
    height: 100%;
  }
  .grid img,
  .one {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .blank {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    color: var(--accent-ink);
    background: linear-gradient(135deg, var(--accent-2), var(--accent-deep));
  }
  .badge {
    position: absolute;
    left: 8px;
    top: 8px;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.7rem;
    font-weight: 800;
    padding: 0.2em 0.55em;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
  }
  :global(body.covers-record) .badge {
    left: 50%;
    translate: -50% 0;
    top: 14px;
  }
  .play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 2.6em;
    height: 2.6em;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
    opacity: 0;
    transition: opacity 0.15s;
  }
  .mix:hover .play,
  .play:focus-visible {
    opacity: 1;
  }
  @media (hover: none) {
    .play {
      opacity: 1;
    }
  }
  .title {
    display: block;
    margin-top: 0.55rem;
    font-weight: 700;
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub {
    font-size: 0.85rem;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
</style>
