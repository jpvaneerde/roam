<script lang="ts">
  // A jam: one queue everyone adds to, playing on one speaker. What's shown comes from the server,
  // which runs the jam, so every device shows the same song at the same moment.
  import { live, jamPosition, outputLabel } from '../lib/live.svelte';
  import { jam, jamCommand, joinJam, leaveJam, type JamOptions } from '../lib/jam.svelte';
  import { player } from '../lib/player.svelte';
  import { router } from '../lib/router.svelte';
  import { session } from '../lib/session.svelte';
  import { toast } from '../lib/toast.svelte';
  import { time, type Track } from '../lib/server';
  import Cover from '../lib/ui/Cover.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import CastButton from '../lib/ui/CastButton.svelte';
  import LyricsPanel from '../lib/ui/LyricsPanel.svelte';

  let { id }: { id: string | null } = $props();

  const j = $derived(id ? (live.jams.find((x) => x.id === id) ?? null) : live.myJam);
  const isHost = $derived(j?.role === 'host');
  const isMember = $derived(j?.role === 'member');
  const inIt = $derived(isHost || isMember);
  const canControl = $derived(isHost || (isMember && !!j?.membersCanSkip));
  const now = $derived(j ? (j.state.queue[j.state.index] ?? null) : null);
  const upcoming = $derived(j ? j.state.queue.slice(j.state.index + 1) : []);
  const others = $derived(live.jams.filter((x) => x.role === 'none'));
  const lyricsOn = $derived(session.site?.features.lyrics !== false);
  let showLyrics = $state(false);

  // The clock ticks here: the server says where the song was and when.
  let clock = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (clock = Date.now()), 500);
    return () => clearInterval(t);
  });
  const pos = $derived.by(() => {
    void clock;
    return j ? jamPosition(j) : 0;
  });
  const len = $derived(now ? now.duration / 1000 : 0);

  $effect(() => {
    if (!id && live.myJam) router.go(`/jam/${live.myJam.id}`, true);
  });

  const where = $derived.by(() => {
    if (!j) return '';
    if (j.output.kind === 'jplayer') return j.output.name;
    if (j.output.name) return j.output.name;
    if (isHost && j.hostDevice === live.device) return 'this device';
    return `${isHost ? 'your' : `${j.host.name.split(' ')[0]}'s`} ${isHost ? 'other device' : 'device'}`;
  });

  let o = $state<JamOptions>({ name: `${session.user?.name.split(' ')[0]}'s jam`, visibility: 'home', membersCanSkip: true, radio: session.site?.features.mixes !== false });
  let busy = $state(false);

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

  async function start(e: SubmitEvent) {
    e.preventDefault();
    await act(async () => router.go(`/jam/${await jam.begin(o)}`, true));
  }

  async function end() {
    if (!confirm('End the jam for everyone?')) return;
    await act(() => jam.end());
    router.go('/jam', true);
  }

  const send = (cmd: Record<string, unknown>) => j && jamCommand(j.id, cmd);
  const remove = (t: Track, i: number) => send({ type: 'remove', index: j!.state.offset + j!.state.index + 1 + i, trackId: t.id });
  const playNow = (t: Track, i: number) => send({ type: 'jump', index: j!.state.offset + j!.state.index + 1 + i, trackId: t.id });
  const mayRemove = (t: Track) => isHost || (isMember && (j!.membersCanSkip || t.by?.id === session.user?.id));
  const who = (t: Track) => (t.by ? (t.by.id === session.user?.id ? 'you' : t.by.name.split(' ')[0]) : t.why ? 'radio' : '');

  function seekTo(e: Event) {
    void send({ type: 'seek', position: Number((e.currentTarget as HTMLInputElement).value) });
  }

  const hearing = $derived(!!j && live.follow?.kind === 'jam' && live.follow.id === j.id);
</script>

{#if j}
  <div class="page-head">
    <div>
      <span class="kind muted"><Icon name="jam" size="1em" /> Jam{j.visibility === 'home' ? ' · at home' : ''}</span>
      <h1>{j.name}</h1>
      <p class="muted">
        {isHost ? 'You host it' : `${j.host.name} hosts it`} · plays on <b>{where}</b>
        {#if j.members.length} · with {j.members.map((m) => m.name.split(' ')[0]).join(', ')}{/if}
      </p>
    </div>
    <div class="row-gap">
      {#if isHost}
        <CastButton label />
        <button class="btn" onclick={end} disabled={busy}>End jam</button>
      {:else if isMember}
        <button class="btn" class:on={hearing} onclick={() => (hearing ? live.stopFollow() : live.followJam(j))} title="Play it on this device too, in step">
          <Icon name="headphones" /> {hearing ? 'Hearing it here' : 'Hear it here'}
        </button>
        <button class="btn" onclick={() => act(async () => { await leaveJam(j.id); router.go('/', true); })} disabled={busy}>Leave</button>
      {:else}
        <button class="btn primary" onclick={() => act(() => joinJam(j.id))} disabled={busy}>Join</button>
      {/if}
    </div>
  </div>

  {#if j.problem}
    <p class="notice error">{j.problem}</p>
  {:else if !j.hostOnline}
    <p class="notice">
      {#if isHost}
        This jam plays on your other device, which isn't open right now.
        <button class="btn small primary" onclick={() => act(() => jam.toHere())}>Play it here</button>
        <span class="muted">Or pick a speaker with “Play on”.</span>
      {:else}
        {j.host.name.split(' ')[0]}'s app is closed. What you add plays once it's back.
      {/if}
    </p>
  {:else if j.estimated}
    <p class="notice muted small">{isHost && !jam.playsHere ? 'Your other device' : `${j.host.name.split(' ')[0]}'s phone`} hasn't checked in for a moment: the song shown is worked out from the songs' lengths.</p>
  {/if}

  <section class="card pad now">
    {#if now}
      <Cover thumb={now.thumb} size={300} alt="{now.title} cover" />
      <div class="info">
        <div class="head">
        <span class="muted small">{j.state.playing ? 'Now playing' : 'Paused'}{who(now) ? ` · ${who(now) === 'radio' ? 'picked by the radio' : `added by ${who(now)}`}` : ''}</span>
        <h2>{now.title}</h2>
        <p class="muted">
          {#if now.artistId}<a href="/artist/{now.artistId}" onclick={router.link}>{now.artist}</a>{:else}{now.artist}{/if}
          —
          {#if now.albumId}<a href="/album/{now.albumId}" onclick={router.link}>{now.album}</a>{:else}{now.album}{/if}
        </p>
        </div>
        <div class="seek">
          <span class="t">{time(pos * 1000)}</span>
          <input type="range" min="0" max={Math.max(1, len)} step="1" value={pos} disabled={!canControl} onchange={seekTo} aria-label="Position" />
          <span class="t">{time(len * 1000)}</span>
        </div>
        {#if inIt}
          <div class="row-gap">
            {#if canControl}
              <button class="btn" onclick={() => send({ type: 'previous' })} aria-label="Previous"><Icon name="prev" /></button>
              <button class="btn primary" onclick={() => send({ type: j.state.playing ? 'pause' : 'play' })} aria-label={j.state.playing ? 'Pause' : 'Play'}><Icon name={j.state.playing ? 'pause' : 'play'} /></button>
              <button class="btn" onclick={() => send({ type: 'skip' })}><Icon name="next" /> Skip</button>
            {/if}
            {#if lyricsOn}<button class="btn ghost" class:on={showLyrics} onclick={() => (showLyrics = !showLyrics)}><Icon name="mic" /> Lyrics</button>{/if}
          </div>
        {/if}
      </div>
    {:else}
      <p class="muted">Nothing playing yet. {inIt ? 'Add songs from any album or song list: “Add to jam”.' : ''}</p>
    {/if}
  </section>

  {#if showLyrics && now}
    <section class="card lyrics-box">
      <LyricsPanel trackId={now.id} position={() => (j ? jamPosition(j) : 0)} onseek={canControl ? (s) => send({ type: 'seek', position: s }) : null} />
    </section>
  {/if}

  {#if inIt}
    <p class="muted hint">
      <Icon name="plus" size="1em" />
      Add songs with “Add to {j.name}” or “Play next in {j.name}” in any song or album menu.
      <a href="/search" onclick={router.link}>Search</a>
    </p>
  {/if}

  <section class="section">
    <h2>Up next{j.radio ? ' · radio keeps it going' : ''}</h2>
    {#if upcoming.length}
      <ol class="queue">
        {#each upcoming as t, i (j.state.rev + ':' + i + t.id)}
          <li class="card" class:radio={!t.by}>
            <Cover thumb={t.thumb} size={80} alt="" />
            <div class="t">
              <b>{t.title}</b>
              <span class="muted">{t.artist}{who(t) ? ` · ${who(t)}` : ''}</span>
            </div>
            {#if inIt}
              <div class="acts">
                {#if canControl}<button class="btn ghost small" onclick={() => playNow(t, i)} aria-label="Play {t.title} now"><Icon name="play" /></button>{/if}
                {#if mayRemove(t)}<button class="btn ghost small" onclick={() => remove(t, i)} aria-label="Remove {t.title}"><Icon name="close" /></button>{/if}
              </div>
            {/if}
          </li>
        {/each}
      </ol>
    {:else}
      <p class="muted">The queue is empty.</p>
    {/if}
  </section>
{:else if id}
  <p class="empty">This jam has ended, or isn't open to you. <a href="/jam" onclick={router.link}>Jams</a></p>
{:else}
  <div class="page-head"><h1>Jam</h1></div>
  <p class="muted lead">One queue that everyone adds to, playing on one speaker. On a JPlayer, Roam's server runs it: phones can be locked or closed. Here or on a Chromecast, your app plays it.</p>

  {#if others.length}
    <section class="section">
      <h2>Open jams</h2>
      {#each others as x (x.id)}
        <div class="card pad row">
          <div><b>{x.name}</b> <span class="muted">· {x.host.name}{x.output.name ? ` · on ${x.output.name}` : ''}</span></div>
          <button class="btn primary small" onclick={() => act(async () => { await joinJam(x.id); router.go(`/jam/${x.id}`); })}>Join</button>
        </div>
      {/each}
    </section>
  {/if}

  <form class="card pad form" onsubmit={start}>
    <h2>Start a jam</h2>
    <label class="field"><span>Name</span><input bind:value={o.name} maxlength="50" required /></label>
    <div class="field">
      <span>Plays on</span>
      <div class="row-gap"><b>{outputLabel() || 'This device'}</b></div>
      <small class="muted">You choose the speaker once it runs, with “Play on” (a JPlayer is the most reliable: it keeps going with your phone locked).</small>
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
      <label class="check"><input type="checkbox" bind:checked={o.radio} /><span>Never run dry<small class="muted">When the queue runs low, radio adds songs like what's playing.</small></span></label>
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
  @media (max-width: 640px) {
    .now {
      grid-template-columns: 88px 1fr;
      gap: 0.9rem;
      align-items: start;
    }
    .now .info {
      display: contents;
    }
    .now .head {
      align-self: center;
    }
    .now .seek,
    .now .info > .row-gap {
      grid-column: 1 / -1;
    }
    .now h2 {
      font-size: 1.15rem;
    }
  }
  .info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .seek {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .seek input {
    flex: 1;
    accent-color: var(--accent);
  }
  .seek .t {
    font-variant-numeric: tabular-nums;
    font-size: 0.8rem;
    color: var(--muted);
    min-width: 2.6em;
  }
  .lyrics-box {
    height: min(55vh, 520px);
    overflow: hidden;
    margin-bottom: 1rem;
    display: flex;
  }
  .lyrics-box :global(.lyrics) {
    flex: 1;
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
  .queue li.radio {
    opacity: 0.85;
  }
  .queue :global(img) {
    width: 44px;
    height: 44px;
    border-radius: 6px;
  }
  .acts {
    display: flex;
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
