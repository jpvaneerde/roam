<script lang="ts">
  import { onMount } from 'svelte';
  import InviteList from '../lib/ui/InviteList.svelte';
  import { session } from '../lib/session.svelte';
  import { router } from '../lib/router.svelte';
  import { player } from '../lib/player.svelte';
  import { libraries } from '../lib/library.svelte';
  import { ACCENTS } from '../lib/look';
  import { api, type InviteView, type Me, type Prefs } from '../lib/server';

  const user = $derived(session.user!);
  const p = $derived(user.prefs);
  const site = $derived(session.site!);
  const set = (patch: Partial<Prefs>) => session.setPrefs(patch);

  const qualities = $derived([
    { id: '', label: `Site default (${label(site.streaming.defaultQuality)})` },
    { id: 'low', label: `Low · ${site.streaming.bitrates.low} kbps` },
    { id: 'medium', label: `Medium · ${site.streaming.bitrates.medium} kbps` },
    { id: 'high', label: `High · ${site.streaming.bitrates.high} kbps` },
    ...(site.streaming.allowOriginal ? [{ id: 'original', label: 'Original (lossless when the file is)' }] : []),
  ]);
  function label(q: string) {
    return { low: 'low', medium: 'medium', high: 'high', original: 'original' }[q] ?? q;
  }

  let name = $state(session.user?.name ?? '');
  let nameMsg = $state<string | null>(null);
  let current = $state('');
  let password = $state('');
  let pwMsg = $state<{ ok: boolean; text: string } | null>(null);
  let invites = $state<InviteView[]>([]);
  let inviteEmail = $state('');
  let inviteNote = $state('');
  let inviteErr = $state<string | null>(null);
  let justMade = $state<InviteView | null>(null);
  let linkMsg = $state<string | null>(router.query.get('linked') ? `Linked your ${router.query.get('linked')} account.` : null);
  let linkErr = $state<string | null>(router.query.get('error'));
  let customAccent = $state(session.user?.prefs.accent || '#10b981');

  async function loadInvites() {
    if (!user.canInvite) return;
    invites = (await api.get<{ invites: InviteView[] }>('/invites')).invites;
  }
  onMount(loadInvites);

  async function saveName(e: SubmitEvent) {
    e.preventDefault();
    const r = await api.patch<{ user: Me }>('/me', { name });
    session.user = r.user;
    nameMsg = 'Saved.';
    setTimeout(() => (nameMsg = null), 2000);
  }

  async function changePassword(e: SubmitEvent) {
    e.preventDefault();
    pwMsg = null;
    try {
      await api.post('/me/password', { current, password });
      current = password = '';
      pwMsg = { ok: true, text: 'Password saved. Other devices were logged out.' };
      await session.load();
    } catch (err) {
      pwMsg = { ok: false, text: (err as Error).message };
    }
  }

  async function makeInvite(e: SubmitEvent) {
    e.preventDefault();
    inviteErr = null;
    try {
      justMade = (await api.post<{ invite: InviteView }>('/invites', { email: inviteEmail.trim() || undefined, note: inviteNote.trim() || undefined })).invite;
      inviteEmail = inviteNote = '';
      await loadInvites();
    } catch (err) {
      inviteErr = (err as Error).message;
    }
  }

  async function withdraw(code: string) {
    await api.del(`/invites/${encodeURIComponent(code)}`);
    await loadInvites();
  }

  async function unlink(provider: string) {
    linkErr = null;
    try {
      await api.del(`/me/identities/${provider}`);
      await session.load();
    } catch (err) {
      linkErr = (err as Error).message;
    }
  }

  async function logout() {
    player.reset();
    await session.logout();
    router.go('/login');
  }

  const linked = $derived(new Set(session.identities.map((i) => i.provider)));
</script>

<div class="page-head"><h1>Settings</h1></div>

<div class="cols">
  <section class="card pad">
    <h2>Look</h2>
    <div class="opt">
      <span class="lbl">Theme</span>
      <div class="seg">
        {#each [['', 'Site default'], ['dark', 'Dark'], ['light', 'Light'], ['retro', 'Retro'], ['auto', 'Follow device']] as [id, l] (id)}
          <button class:on={p.theme === id} onclick={() => set({ theme: id as Prefs['theme'] })}>{l}</button>
        {/each}
      </div>
    </div>
    <div class="opt">
      <span class="lbl">Accent colour</span>
      <div class="swatches">
        <button class="sw site" class:on={!p.accent} onclick={() => set({ accent: '' })} title="Site default">
          <i style:background={site.branding.accent || undefined}></i><span>Default</span>
        </button>
        {#each ACCENTS.filter((a) => a.hex) as a (a.hex)}
          <button class="sw" class:on={p.accent === a.hex} onclick={() => set({ accent: a.hex })} title={a.name} aria-label={a.name}><i style:background={a.hex}></i></button>
        {/each}
        <label class="sw custom" title="Your own colour">
          <input type="color" bind:value={customAccent} onchange={() => set({ accent: customAccent })} aria-label="Pick your own colour" />
        </label>
      </div>
    </div>
    <div class="opt">
      <span class="lbl">Spacing</span>
      <div class="seg">
        <button class:on={p.density === 'comfortable'} onclick={() => set({ density: 'comfortable' })}>Comfortable</button>
        <button class:on={p.density === 'compact'} onclick={() => set({ density: 'compact' })}>Compact</button>
      </div>
    </div>
    <div class="opt">
      <span class="lbl">Cover size</span>
      <div class="seg">
        <button class:on={p.gridSize === 's'} onclick={() => set({ gridSize: 's' })}>Small</button>
        <button class:on={p.gridSize === 'm'} onclick={() => set({ gridSize: 'm' })}>Medium</button>
        <button class:on={p.gridSize === 'l'} onclick={() => set({ gridSize: 'l' })}>Large</button>
      </div>
    </div>
    <div class="opt">
      <span class="lbl">Cover shape</span>
      <div class="seg">
        <button class:on={p.coverShape === 'square'} onclick={() => set({ coverShape: 'square' })}>Square</button>
        <button class:on={p.coverShape === 'rounded'} onclick={() => set({ coverShape: 'rounded' })}>Rounded</button>
        <button class:on={p.coverShape === 'record'} onclick={() => set({ coverShape: 'record' })}>Record</button>
      </div>
    </div>
    <div class="opt">
      <span class="lbl">Now playing</span>
      <div class="seg">
        <button class:on={p.nowPlaying === 'turntable'} onclick={() => set({ nowPlaying: 'turntable' })} disabled={!site.features.turntable}>Turntable</button>
        <button class:on={p.nowPlaying === 'cover' || !site.features.turntable} onclick={() => set({ nowPlaying: 'cover' })}>Big cover</button>
      </div>
    </div>
    <label class="check"><input type="checkbox" checked={p.backdrop} onchange={(e) => set({ backdrop: e.currentTarget.checked })} /><span>Blurred cover behind now playing</span></label>
    {#if site.features.lyrics}
      <div class="opt">
        <span class="lbl">Lyrics text size</span>
        <div class="seg">
          <button class:on={p.lyricsSize === 's'} onclick={() => set({ lyricsSize: 's' })}>Small</button>
          <button class:on={p.lyricsSize === 'm'} onclick={() => set({ lyricsSize: 'm' })}>Medium</button>
          <button class:on={p.lyricsSize === 'l'} onclick={() => set({ lyricsSize: 'l' })}>Large</button>
        </div>
      </div>
      <label class="check"><input type="checkbox" checked={p.lyricsOpen} onchange={(e) => set({ lyricsOpen: e.currentTarget.checked })} /><span>Show lyrics when opening now playing</span></label>
    {/if}
  </section>

  <section class="card pad">
    <h2>Playback</h2>
    <label class="field">
      <span>Quality on Wi-Fi and cable</span>
      <select value={p.quality} onchange={(e) => set({ quality: e.currentTarget.value as Prefs['quality'] })}>
        {#each qualities as q (q.id)}<option value={q.id}>{q.label}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Quality on mobile data</span>
      <select value={p.mobileQuality} onchange={(e) => set({ mobileQuality: e.currentTarget.value as Prefs['mobileQuality'] })}>
        <option value="">Same as above</option>
        {#each qualities.slice(1) as q (q.id)}<option value={q.id}>{q.label}</option>{/each}
      </select>
      <small class="muted">Used when the browser says you're on a cellular connection (Chrome on Android) or in data-saver mode.</small>
    </label>
    <label class="check"><input type="checkbox" checked={p.preload} onchange={(e) => set({ preload: e.currentTarget.checked })} /><span>Load the next track early<small class="muted">No gap between songs. Uses a little more data.</small></span></label>
    <label class="check"><input type="checkbox" checked={p.rememberQueue} onchange={(e) => set({ rememberQueue: e.currentTarget.checked })} /><span>Remember my queue<small class="muted">Pick up where you left off, on any device.</small></span></label>
    <label class="check"><input type="checkbox" checked={p.shortcuts} onchange={(e) => set({ shortcuts: e.currentTarget.checked })} /><span>Keyboard shortcuts<small class="muted"><kbd>Space</kbd> play/pause · <kbd>←</kbd><kbd>→</kbd> 10 s · <kbd>Shift</kbd>+<kbd>←</kbd><kbd>→</kbd> track · <kbd>M</kbd> mute · <kbd>/</kbd> search</small></span></label>

    {#if session.site?.social?.enabled}
      <h2 class="sp">Listening together</h2>
      <label class="field">
        <span>Who sees what I play</span>
        <select value={p.share} onchange={(e) => set({ share: e.currentTarget.value as Prefs['share'] })}>
          <option value="home">People at home, when we're both at home</option>
          <option value="always">Everyone with an account</option>
          <option value="off">Nobody</option>
        </select>
        <small class="muted">They can then listen along. Jams are separate: you choose who can join each one.</small>
      </label>
    {/if}

    <h2 class="sp">Browsing</h2>
    <label class="field">
      <span>Start page</span>
      <select value={p.startPage} onchange={(e) => set({ startPage: e.currentTarget.value as Prefs['startPage'] })}>
        <option value="home">Home</option>
        <option value="albums">Albums</option>
        <option value="artists">Artists</option>
      </select>
      <small class="muted">The album sort you pick on the Albums page is remembered too.</small>
    </label>
    {#if p.savedViews.length}
      <div class="opt">
        <span class="lbl">Saved views</span>
        <ul class="views">
          {#each p.savedViews as v (v.name)}
            <li>
              <a href={v.path} onclick={router.link}>{v.name}</a>
              <button class="btn ghost small" onclick={() => set({ savedViews: p.savedViews.filter((x) => x.name !== v.name) })}>Remove</button>
            </li>
          {/each}
        </ul>
        <small class="muted">Save a view with the Save button next to the filters on Albums, Artists or Songs.</small>
      </div>
    {/if}
    {#if libraries.list.length > 1}
      <label class="field">
        <span>Library</span>
        <select value={libraries.current} onchange={(e) => set({ library: e.currentTarget.value })}>
          {#each libraries.list as l (l.id)}<option value={l.id}>{l.title}</option>{/each}
        </select>
      </label>
    {/if}
  </section>

  <section class="card pad">
    <h2>Account</h2>
    <p class="muted">{user.email}{user.role === 'admin' ? ' · admin' : ''}</p>
    <form onsubmit={saveName} class="inline-form">
      <label class="field grow"><span>Name</span><input bind:value={name} maxlength="40" required /></label>
      <button class="btn" type="submit">Save</button>
      {#if nameMsg}<span class="muted">{nameMsg}</span>{/if}
    </form>

    <form onsubmit={changePassword} class="stack">
      <h3>{user.hasPassword ? 'Change password' : 'Set a password'}</h3>
      {#if user.hasPassword}<label class="field"><span>Current password</span><input type="password" bind:value={current} autocomplete="current-password" required /></label>{/if}
      <label class="field"><span>New password</span><input type="password" bind:value={password} autocomplete="new-password" minlength="10" required /></label>
      <button class="btn" type="submit">Save password</button>
      {#if pwMsg}<p class="notice {pwMsg.ok ? 'ok' : 'error'}">{pwMsg.text}</p>{/if}
    </form>

    {#if session.providers.length}
      <h3>Sign-in with</h3>
      {#if linkMsg}<p class="notice ok">{linkMsg}</p>{/if}
      {#if linkErr}<p class="notice error">{linkErr}</p>{/if}
      <ul class="providers">
        {#each session.providers as pr (pr.id)}
          <li>
            <span>{pr.label}</span>
            {#if linked.has(pr.id)}
              <span class="muted">{session.identities.find((i) => i.provider === pr.id)?.email ?? 'linked'}</span>
              <button class="btn ghost small" onclick={() => unlink(pr.id)}>Unlink</button>
            {:else}
              <a class="btn small" href="/api/auth/oidc/{pr.id}/start?link=1">Link</a>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <button class="btn danger logout" onclick={logout}>Log out</button>
  </section>

  {#if user.canInvite}
    <section class="card pad">
      <h2>Invite people</h2>
      <p class="muted">An invite lets one person make an account. Links work for 14 days.</p>
      <form onsubmit={makeInvite} class="stack">
        <label class="field"><span>Their email (optional: only they can use it)</span><input type="email" bind:value={inviteEmail} /></label>
        <label class="field"><span>Note (optional)</span><input bind:value={inviteNote} maxlength="100" placeholder="e.g. for Anna" /></label>
        <button class="btn primary" type="submit">Make an invite</button>
        {#if inviteErr}<p class="notice error">{inviteErr}</p>{/if}
        {#if justMade}<p class="notice ok">Send this link: <a href={justMade.link}>{justMade.link}</a></p>{/if}
      </form>
      <InviteList {invites} onwithdraw={withdraw} />
    </section>
  {/if}
</div>

<style>
  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr));
    gap: 1.25rem;
    align-items: start;
  }
  .pad {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  h2 {
    font-size: 1.25rem;
  }
  h2.sp {
    margin-top: 0.75rem;
  }
  h3 {
    font-size: 1rem;
    margin-top: 0.5rem;
  }
  .opt {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .lbl {
    font-size: 0.875rem;
    color: var(--muted);
    font-weight: 600;
  }
  .check span {
    display: flex;
    flex-direction: column;
  }
  .check small {
    font-size: 0.8rem;
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .sw {
    width: 2.2rem;
    height: 2.2rem;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 2px solid transparent;
    position: relative;
  }
  .sw i {
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 50%;
    background: #10b981;
    display: block;
  }
  .sw.on {
    border-color: var(--text);
  }
  .sw.site {
    width: auto;
    border-radius: 999px;
    padding: 0 0.6rem 0 0.2rem;
    display: flex;
    gap: 0.4rem;
    font-weight: 700;
    font-size: 0.85rem;
    background: var(--bg-2);
  }
  .custom {
    overflow: hidden;
    background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red);
    cursor: pointer;
  }
  .custom input {
    opacity: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }
  .inline-form {
    display: flex;
    gap: 0.5rem;
    align-items: flex-end;
  }
  .grow {
    flex: 1;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .providers {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .providers li {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    padding: 0.5rem 0;
    border-top: 1px solid var(--line);
  }
  .providers li > span:first-child {
    font-weight: 700;
    min-width: 6em;
  }
  .views {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .views li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.35rem 0;
    border-top: 1px solid var(--line);
  }
  .views a {
    font-weight: 700;
    color: var(--text);
  }
  .logout {
    align-self: flex-start;
    margin-top: 0.5rem;
  }
</style>
