<script lang="ts">
  // A jam: one queue everyone adds to, playing on the host's speaker.
  import { live } from '../lib/live.svelte';
  import { jam, jamCommand, joinJam, leaveJam, type JamOptions } from '../lib/jam.svelte';
  import { outputLabel } from '../lib/live.svelte';
  import { player } from '../lib/player.svelte';
  import { router } from '../lib/router.svelte';
  import { session } from '../lib/session.svelte';
  import { toast } from '../lib/toast.svelte';
  import type { Track } from '../lib/server';
  import Cover from '../lib/ui/Cover.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import CastButton from '../lib/ui/CastButton.svelte';

  let { id }: { id: string | null } = $props();

  const j = $derived(id ? live.jams.find((x) => x.id === id) ?? null : live.myJam);
  const isHost = $derived(j?.role === 'host');
  const isMember = $derived(j?.role === 'member');
  const canSkip = $derived(isHost || (isMember && !!j?.membersCanSkip));
  const now = $derived(j ? j.state.queue[j.state.index] ?? null : null);
  const upcoming = $derived(j ? j.state.queue.slice(j.state.index + 1) : []);
  const others = $derived(live.jams.filter((x) => x.role === 'none'));

  // After joining from a link, or when ours shows up: go to its own address.
  $effect(() => {
    if (!id && live.myJam) router.go(`/jam/${live.myJam.id}`, true);
  });

  let o = $state<JamOptions>({ name: `${session.user?.name.split(' ')[0]}'s jam`, visibility: 'home', membersCanSkip: true, radio: true });
  let busy = $state(false);

  async function start(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      const newId = await jam.start(o);
      router.go(`/jam/${newId}`, true);
    } catch (err) {
      toast.show((err as Error).message, 'error');
    } finally {
      busy = false;
    }
  }

  async function act(fn: () => Promise<unknown>) {
    busy = true;
    try {
      await fn();
    } catch (err) {
      toast.show((err as Error).message, 'error');
    } finally {
      busy = false;
    }
  }

  async function end() {
    if (!confirm('End the jam for everyone?')) return;
    await act(() => jam.end());
    router.go('/jam', true);
  }

  function skip() {
    if (isHost) void player.nextTrack(true);
    else void jamCommand(j!.id, { type: 'skip' });
  }

  function toggle() {
    if (isHost) player.toggle();
    else void jamCommand(j!.id, { type: j!.state.playing ? 'pause' : 'play' });
  }

  function remove(t: Track, i: number) {
    if (isHost) player.removeAt(player.index + 1 + i);
    else void jamCommand(j!.id, { type: 'remove', index: j!.state.index + 1 + i, trackId: t.id });
  }

  const mayRemove = (t: Track) => isHost || (isMember && (j!.membersCanSkip || t.by?.id === session.user?.id));

  /** Members can hear it on their own device too (in step with the host). */
  function hearHere() {
    const host = live.people.find((p) => p.id === j?.host.id);
    if (host) void live.startFollow(host);
    else toast.show(`${j?.host.name} doesn't share what they play with you.`, 'error');
  }
</script>

{#if j}
  <div class="page-head">
    <div>
      <span class="kind muted"><Icon name="jam" size="1em" /> Jam{j.visibility === 'home' ? ' · at home' : ''}</span>
      <h1>{j.name}</h1>
      <p class="muted">
        {isHost ? 'You host it' : `${j.host.name} hosts it`}
        {#if j.state.output} · plays on <b>{j.state.output}</b>{:else if j.hostOnline} · plays on {isHost ? 'this device' : `${j.host.name}'s device`}{/if}
        {#if j.members.length} · with {j.members.map((m) => m.name).join(', ')}{/if}
      </p>
    </div>
    <div class="row-gap">
      {#if isHost}
        <CastButton />
        <button class="btn" onclick={end} disabled={busy}>End jam</button>
      {:else if isMember}
        {#if live.follow?.id === j.host.id}
          <button class="btn on" onclick={() => live.stopFollow()}><Icon name="headphones" /> Hearing it here</button>
        {:else}
          <button class="btn" onclick={hearHere} title="Play it on this device too, in step"><Icon name="headphones" /> Hear it here</button>
        {/if}
        <button class="btn" onclick={() => act(async () => { await leaveJam(j.id); router.go('/', true); })} disabled={busy}>Leave</button>
      {:else}
        <button class="btn primary" onclick={() => act(() => joinJam(j.id))} disabled={busy || !j.hostOnline}>Join</button>
      {/if}
    </div>
  </div>

  {#if !j.hostOnline}
    <p class="notice">{isHost ? 'This jam belongs to another of your devices; open it there to keep it going.' : `${j.host.name}'s app is closed, so the jam is on hold.`}</p>
  {/if}

  <section class="card pad now">
    {#if now}
      <Cover thumb={now.thumb} size={300} alt="{now.title} cover" />
      <div class="info">
        <span class="muted small">Now playing{now.by ? ` · added by ${now.by.id === session.user?.id ? 'you' : now.by.name}` : ''}</span>
        <h2>{now.title}</h2>
        <p class="muted">{now.artist} — {now.album}</p>
        {#if j.role !== 'none'}
          <div class="row-gap">
            {#if canSkip}
              <button class="btn" onclick={toggle} aria-label={j.state.playing ? 'Pause' : 'Play'}><Icon name={j.state.playing ? 'pause' : 'play'} /></button>
              <button class="btn" onclick={skip}><Icon name="next" /> Skip</button>
            {/if}
          </div>
        {/if}
      </div>
    {:else}
      <p class="muted">Nothing playing yet. {j.role !== 'none' ? 'Add songs from any album or song list: “Add to jam”.' : ''}</p>
    {/if}
  </section>

  {#if j.role !== 'none'}
    <p class="muted hint">
      <Icon name="plus" size="1em" />
      {isHost ? 'What you add to your queue goes into the jam. Others add with “Add to jam” in any song menu.' : 'Add songs with “Add to jam” or “Play next in jam” in any song or album menu.'}
      <a href="/search" onclick={router.link}>Search</a>
    </p>
  {/if}

  <section class="section">
    <h2>Up next</h2>
    {#if upcoming.length}
      <ol class="queue">
        {#each upcoming as t, i (i + t.id)}
          <li class="card">
            <Cover thumb={t.thumb} size={80} alt="" />
            <div class="t">
              <b>{t.title}</b>
              <span class="muted">{t.artist}{t.by ? ` · ${t.by.id === session.user?.id ? 'you' : t.by.name}` : t.why ? ' · radio' : ''}</span>
            </div>
            {#if j.role !== 'none' && mayRemove(t)}
              <button class="btn ghost small" onclick={() => remove(t, i)} aria-label="Remove {t.title}"><Icon name="close" /></button>
            {/if}
          </li>
        {/each}
      </ol>
    {:else}
      <p class="muted">The queue is empty{isHost && player.radio ? ': radio picks the next songs' : ''}.</p>
    {/if}
  </section>
{:else if id}
  <p class="empty">This jam has ended, or isn't open to you. <a href="/jam" onclick={router.link}>Jams</a></p>
{:else}
  <div class="page-head"><h1>Jam</h1></div>
  <p class="muted lead">One queue that everyone adds to, playing on one speaker: this device, a JPlayer or a Chromecast. You host it; your app plays it, so keep Roam open.</p>

  {#if others.length}
    <section class="section">
      <h2>Open jams</h2>
      {#each others as x (x.id)}
        <div class="card pad row">
          <div><b>{x.name}</b> <span class="muted">· {x.host.name}{x.state.output ? ` · on ${x.state.output}` : ''}</span></div>
          <button class="btn primary small" onclick={() => act(async () => { await joinJam(x.id); router.go(`/jam/${x.id}`); })} disabled={!x.hostOnline}>Join</button>
        </div>
      {/each}
    </section>
  {/if}

  <form class="card pad form" onsubmit={start}>
    <h2>Start a jam</h2>
    <label class="field"><span>Name</span><input bind:value={o.name} maxlength="50" required /></label>
    <div class="field">
      <span>Plays on</span>
      <div class="row-gap"><b>{outputLabel() || 'This device'}</b> <CastButton /></div>
      <small class="muted">Pick a JPlayer or Chromecast first to play it on a speaker. You can change it during the jam.</small>
    </div>
    <label class="field">
      <span>Who can join</span>
      <select bind:value={o.visibility}>
        <option value="home">People at home</option>
        <option value="everyone">Everyone with an account</option>
      </select>
    </label>
    <label class="check"><input type="checkbox" bind:checked={o.membersCanSkip} /><span>Others may skip, pause and remove songs<small class="muted">Otherwise they can only add songs and remove their own.</small></span></label>
    {#if session.site?.features.mixes !== false}
      <label class="check"><input type="checkbox" bind:checked={o.radio} /><span>Never run dry<small class="muted">When the queue runs out, radio adds songs like what's playing.</small></span></label>
    {/if}
    <p class="muted small">{player.queue.length ? `Your current queue (${player.queue.length} songs) becomes the jam's queue.` : 'Start with an empty queue, or play something first.'}</p>
    <div><button class="btn primary" disabled={busy}><Icon name="jam" /> Start jam</button></div>
  </form>
{/if}

<style>
  .now {
    display: grid;
    grid-template-columns: minmax(96px, 160px) 1fr;
    gap: 1.25rem;
    align-items: center;
    margin-bottom: 1rem;
  }
  .now h2 {
    margin: 0.2rem 0;
  }
  .hint :global(svg) {
    vertical-align: -0.15em;
  }
  .queue {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .queue li {
    display: grid;
    grid-template-columns: 44px 1fr auto;
    gap: 0.75rem;
    align-items: center;
    padding: 0.4rem 0.6rem;
  }
  .queue :global(img) {
    width: 44px;
    height: 44px;
    border-radius: 6px;
  }
  .t {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .t > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    margin-bottom: 0.5rem;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    max-width: 560px;
  }
  .lead {
    max-width: 60ch;
  }
  .small {
    font-size: 0.85rem;
  }
  .kind {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
  }
</style>
