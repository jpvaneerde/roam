<script lang="ts">
  // Home: who's listening now (that you may see) and jams you can join.
  import { live, type LivePerson } from '../live.svelte';
  import { joinJam } from '../jam.svelte';
  import { router } from '../router.svelte';
  import { toast } from '../toast.svelte';
  import Cover from './Cover.svelte';
  import Icon from './Icon.svelte';

  const openJams = $derived(live.jams.filter((j) => j.role === 'none'));

  async function join(id: string) {
    try {
      await joinJam(id);
      router.go(`/jam/${id}`);
    } catch (e) {
      toast.show((e as Error).message, 'error');
    }
  }

  function where(p: LivePerson) {
    return [p.output && `on ${p.output}`, p.home && 'at home', !p.playing && 'paused'].filter(Boolean).join(' · ');
  }
</script>

{#if live.connected && (live.people.length || openJams.length || live.myJam)}
  <section class="section">
    <div class="section-head">
      <h2>{live.home ? 'Listening at home' : 'Listening now'}</h2>
      <a href="/jam" onclick={router.link}>{live.myJam ? 'Your jam' : 'Start a jam'}</a>
    </div>
    <div class="shelf">
      {#each openJams as j (j.id)}
        {@const t = j.state.queue[j.state.index]}
        <div class="card person jam">
          <Cover thumb={t?.thumb} size={120} alt="" />
          <div class="who">
            <b><Icon name="jam" size="1em" /> {j.name}</b>
            <span class="muted">{j.host.name}{j.members.length ? ` + ${j.members.length}` : ''}{j.state.output ? ` · on ${j.state.output}` : ''}</span>
            {#if t}<span class="what">{t.title} <span class="muted">— {t.artist}</span></span>{/if}
          </div>
          <button class="btn primary small" onclick={() => join(j.id)} disabled={!j.hostOnline} title={j.hostOnline ? '' : 'The host’s app is closed'}>Join</button>
        </div>
      {/each}
      {#each live.people as p (p.id)}
        <div class="card person">
          <Cover thumb={p.track?.thumb} size={120} alt="" />
          <div class="who">
            <b>{p.name}</b>
            {#if p.track}<span class="what">{p.track.title} <span class="muted">— {p.track.artist}</span></span>{/if}
            <span class="muted small">{where(p)}</span>
          </div>
          {#if p.jam && live.myJam?.id !== p.jam.id}
            <button class="btn small" onclick={() => join(p.jam!.id)}>Join jam</button>
          {:else if live.follow?.id === p.id}
            <button class="btn small on" onclick={() => live.stopFollow()}>Stop</button>
          {:else}
            <button class="btn small" onclick={() => live.startFollow(p)} title="Play the same song here, in step"><Icon name="headphones" size="1em" /> Listen along</button>
          {/if}
        </div>
      {/each}
    </div>
  </section>
{/if}

<style>
  .shelf {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 0.75rem;
  }
  .person {
    display: grid;
    grid-template-columns: 56px 1fr auto;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem;
  }
  .person :global(img),
  .person :global(.cover) {
    width: 56px;
    height: 56px;
    border-radius: 8px;
  }
  .jam {
    border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  }
  .who {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 0.1rem;
  }
  .who > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .small {
    font-size: 0.82rem;
  }
</style>
