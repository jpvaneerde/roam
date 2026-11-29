<script lang="ts">
  import { untrack } from 'svelte';
  import { api, type Page, type Track } from '../lib/server';
  import { libraries } from '../lib/library.svelte';
  import { router } from '../lib/router.svelte';
  import { player } from '../lib/player.svelte';
  import { toast } from '../lib/toast.svelte';
  import { Browser } from '../lib/browse.svelte';
  import FilterBar from '../lib/ui/FilterBar.svelte';
  import TrackList from '../lib/ui/TrackList.svelte';
  import Sentinel from '../lib/ui/Sentinel.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  const list = new Browser<Track>();
  let base = '';

  $effect(() => {
    const lib = libraries.current;
    const q = new URLSearchParams(router.query);
    q.set('lib', lib);
    base = `/tracks?${q.toString()}`;
    if (lib) untrack(() => list.reset(base));
  });

  /** Everything that matches (up to 1000 songs), not only what's loaded. */
  async function all(): Promise<Track[]> {
    if (list.items.length >= list.total) return list.items;
    const out: Track[] = [];
    while (out.length < Math.min(list.total, 1000)) {
      const r = await api.get<Page<Track>>(`${base}&start=${out.length}&size=200`);
      out.push(...r.items);
      if (!r.items.length) break;
    }
    return out;
  }

  async function playAll(shuffle: boolean) {
    try {
      await player.playList(await all(), 0, { shuffle });
    } catch (e) {
      toast.show((e as Error).message, 'error');
    }
  }

  async function queueAll() {
    const t = await all();
    player.enqueue(t);
    toast.show(`Added ${t.length} songs to the queue`);
  }
</script>

<div class="page-head">
  <h1>Songs <span class="muted count tabular">{list.total || ''}</span></h1>
  <div class="row-gap">
    <button class="btn primary" onclick={() => playAll(false)} disabled={!list.total}><Icon name="play" /> Play</button>
    <button class="btn" onclick={() => playAll(true)} disabled={!list.total}><Icon name="shuffle" /> Shuffle</button>
    <button class="btn ghost" onclick={queueAll} disabled={!list.total} title="Add all to the queue" aria-label="Add all to the queue"><Icon name="queue" /></button>
  </div>
</div>
<FilterBar kind="track" defaultSort="title" />

{#if list.error}<p class="notice error">{list.error}</p>{/if}
{#if !list.loading && !list.items.length && !list.error}<p class="empty">No songs match.</p>{/if}
<TrackList tracks={list.items} mode="mixed" />
{#if list.loading}<div class="loading"></div>{/if}
<Sentinel more={() => list.more(100)} active={!list.done} />

<style>
  .count {
    font-size: 0.55em;
    font-weight: 700;
  }
</style>
