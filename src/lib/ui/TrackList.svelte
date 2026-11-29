<script lang="ts">
  import { live } from '../live.svelte';
  import { addToJam } from '../jam.svelte';
  // In someone else's jam, songs go there; hosts' own queue is the jam.
  const jamOn = $derived(!!live.myJam && live.myJam.role === 'member');
  import { time, type Track } from '../server';
  import { player } from '../player.svelte';
  import { router } from '../router.svelte';
  import { session } from '../session.svelte';
  import { toast } from '../toast.svelte';
  import Icon from './Icon.svelte';
  import More from './More.svelte';
  import Cover from './Cover.svelte';
  import { trackRadio } from '../actions';
  import { longpress } from '../gestures';

  let menuFor = $state<string | null>(null);

  /** album: numbers + discs, no covers. mixed: covers + album names (search, artist top). */
  let { tracks, mode = 'album' }: { tracks: Track[]; mode?: 'album' | 'mixed' } = $props();

  const discs = $derived(new Set(tracks.map((t) => t.disc ?? 1)).size > 1);
  const allowDownload = $derived(!!session.site?.streaming.allowDownload);

  function play(i: number) {
    if (player.current?.id === tracks[i].id && player.queue === tracks) return player.toggle();
    void player.playList(tracks, i);
  }
</script>

<ol class="tracks" class:mixed={mode === 'mixed'}>
  {#each tracks as t, i (t.id + ':' + i)}
    {#if mode === 'album' && discs && (i === 0 || (tracks[i - 1].disc ?? 1) !== (t.disc ?? 1))}
      <li class="disc muted">Disc {t.disc ?? 1}</li>
    {/if}
    {@const on = player.current?.id === t.id}
    <li class="row" class:on>
      <button class="hit" onclick={() => play(i)} aria-label="Play {t.title}" use:longpress={() => (menuFor = t.id + ':' + i)}>
        <span class="num tabular">
          {#if on && player.playing}<span class="eq" aria-label="Playing"><i></i><i></i><i></i></span>
          {:else if mode === 'mixed'}<span class="mini"><Cover thumb={t.thumb} size={48} /></span>
          {:else}{t.index ?? i + 1}{/if}
        </span>
        <span class="main">
          <span class="title">{t.title}</span>
          {#if mode === 'mixed' || t.artist !== tracks[0]?.artist}<span class="artist muted">{t.artist}{mode === 'mixed' && t.album ? ` · ${t.album}` : ''}</span>{/if}
          {#if t.why}<span class="why">{t.why}{t.plays === 0 ? ' · new to you' : ''}</span>{/if}
        </span>
        <span class="dur muted tabular">{time(t.duration)}</span>
      </button>
      <More
        title={t.title}
        bind:open={() => menuFor === t.id + ':' + i, (v) => (menuFor = v ? t.id + ':' + i : null)}
        label="More for {t.title}"
        items={[
          { label: `Play next in ${live.myJam?.name}`, icon: 'jam', hidden: !jamOn, run: () => addToJam([t], 'next') },
          { label: `Add to ${live.myJam?.name}`, icon: 'jam', hidden: !jamOn, run: () => addToJam([t], 'end') },
          { label: 'Play next', icon: 'playnext', run: () => { player.playNext([t]); toast.show(`“${t.title}” plays next`); } },
          { label: 'Add to queue', icon: 'queue', run: () => { player.enqueue([t]); toast.show(`Added “${t.title}” to the queue`); } },
          { label: 'Start radio', icon: 'radio', hidden: session.site?.features.mixes === false, run: () => trackRadio(t) },
          { label: 'Go to album', icon: 'album', hidden: !t.albumId || mode === 'album', run: () => router.go(`/album/${t.albumId}`) },
          { label: 'Go to artist', icon: 'artist', hidden: !t.artistId, run: () => router.go(`/artist/${t.artistId}`) },
          { label: 'Download', icon: 'download', hidden: !allowDownload, run: () => (location.href = `/api/download/${encodeURIComponent(t.id)}`) },
        ]} />
    </li>
  {/each}
</ol>

<style>
  .tracks {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .disc {
    font-weight: 800;
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    padding: 1rem 0.75rem 0.35rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 10px;
  }
  .row:hover {
    background: var(--card);
  }
  .row.on .title {
    color: var(--accent-2);
  }
  .hit {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.9rem;
    padding: var(--row-pad, 0.55rem) 0.75rem;
    text-align: left;
  }
  :global(body.compact) .hit {
    --row-pad: 0.3rem;
  }
  .num {
    width: 2.2em;
    flex: none;
    text-align: right;
    color: var(--muted);
    display: flex;
    justify-content: flex-end;
  }
  .mixed .num {
    width: 2.6em;
  }
  .mini {
    width: 2.6em;
    display: block;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title,
  .artist {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title {
    font-weight: 600;
  }
  .artist {
    font-size: 0.85rem;
  }
  .why {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--accent-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dur {
    font-size: 0.875rem;
  }
  .eq {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 1em;
  }
  .eq i {
    width: 3px;
    background: var(--accent);
    border-radius: 2px;
    animation: eq 0.9s ease-in-out infinite;
  }
  .eq i:nth-child(2) {
    animation-delay: -0.3s;
  }
  .eq i:nth-child(3) {
    animation-delay: -0.6s;
  }
  @keyframes eq {
    0%,
    100% {
      height: 30%;
    }
    50% {
      height: 100%;
    }
  }
</style>
