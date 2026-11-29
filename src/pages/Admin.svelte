<script lang="ts">
  import { onMount } from 'svelte';
  import { api, type InviteView, type Library, type Quality, type Theme } from '../lib/server';
  import { session } from '../lib/session.svelte';
  import { libraries } from '../lib/library.svelte';
  import { router } from '../lib/router.svelte';
  import InviteList from '../lib/ui/InviteList.svelte';

  interface AdminSettings {
    branding: { name: string; prefix: string; tagline: string; defaultTheme: Theme; accent: string };
    plex: { url: string; token: string; libraries: string[]; scrobble: boolean; clientId: string; hasToken: boolean; tokenFromEnv: boolean; urlFromEnv: boolean };
    streaming: { allowOriginal: boolean; defaultQuality: Quality; format: 'mp3' | 'aac' | 'opus'; bitrates: { low: number; medium: number; high: number }; allowDownload: boolean };
    access: { usersCanInvite: boolean };
    jplayer: { hubUrl: string; who: 'admins' | 'everyone' };
    oidc: {
      google: { enabled: boolean; clientId: string; clientSecret: string; hasSecret: boolean; fromEnv: boolean };
      microsoft: { enabled: boolean; clientId: string; clientSecret: string; tenant: string; hasSecret: boolean; fromEnv: boolean };
    };
    features: { search: boolean; recentlyPlayed: boolean; turntable: boolean; lyrics: boolean; browseSongs: boolean; genres: boolean; mixes: boolean; cast: boolean };
    lyrics: { lrclib: boolean };
    social: { enabled: boolean; homeNetworks: string };
  }
  interface UserRow {
    id: string;
    email: string;
    name: string;
    role: 'user' | 'admin';
    disabled: number;
    createdAt: number;
    lastLoginAt: number | null;
    invitedBy: string | null;
    plays: number;
    lastPlayAt: number | null;
  }

  const TABS = [
    { id: 'server', label: 'Music server' },
    { id: 'look', label: 'Name & look' },
    { id: 'streaming', label: 'Streaming' },
    { id: 'features', label: 'Features' },
    { id: 'signin', label: 'Sign-in' },
    { id: 'people', label: 'People' },
  ];
  const tab = $derived(router.path.split('/')[2] || 'server');

  let s = $state<AdminSettings | null>(null);
  let transcodes = $state(0);
  let msg = $state<{ ok: boolean; text: string } | null>(null);
  let busy = $state(false);
  let token = $state('');
  let test = $state<{ ok: boolean; error?: string; server?: { name: string; version: string }; libraries?: Library[] } | null>(null);
  let pin = $state<{ id: number; authUrl: string } | null>(null);
  let servers = $state<{ index: number; name: string; owned: boolean; connections: { uri: string; local: boolean }[] }[] | null>(null);
  let pickServer = $state(0);
  let pickUrl = $state('');
  let users = $state<UserRow[]>([]);
  let jpTest = $state<{ ok: boolean; error?: string; players?: { name: string; room: string; online: boolean }[] } | null>(null);

  async function testHub() {
    if (!s) return;
    jpTest = null;
    jpTest = await api.post('/admin/jplayer/test', { hubUrl: s.jplayer.hubUrl });
  }
  let oidcInfo = $state<{ redirect: { google: string; microsoft: string }; origin: string } | null>(null);
  let secrets = $state({ google: '', microsoft: '' });
  let oidcTest = $state<Record<string, { ok: boolean; issuer?: string; error?: string } | null>>({ google: null, microsoft: null });
  let copied = $state('');
  // Microsoft: which accounts may sign in.
  let msMode = $state<'common' | 'organizations' | 'consumers' | 'tenant'>('common');
  let msTenant = $state('');
  let allInvites = $state<InviteView[]>([]);

  async function load() {
    const r = await api.get<{ settings: AdminSettings; transcodes: number }>('/admin/settings');
    s = r.settings;
    transcodes = r.transcodes;
  }

  onMount(async () => {
    await load();
    if (s) {
      const t = s.oidc.microsoft.tenant;
      msMode = ['common', 'organizations', 'consumers'].includes(t) ? (t as typeof msMode) : 'tenant';
      msTenant = msMode === 'tenant' ? t : '';
    }
    if (s?.plex.hasToken && s.plex.url) void runTest();
  });

  $effect(() => {
    if (tab === 'people') void loadPeople();
    if (tab === 'signin' && !oidcInfo) api.get<typeof oidcInfo>('/admin/oidc/info').then((r) => (oidcInfo = r));
  });

  async function saveOidc() {
    if (!s) return;
    s.oidc.microsoft.tenant = msMode === 'tenant' ? msTenant.trim() : msMode;
    busy = true;
    msg = null;
    try {
      const patch = {
        oidc: {
          google: { ...$state.snapshot(s.oidc.google), clientSecret: secrets.google },
          microsoft: { ...$state.snapshot(s.oidc.microsoft), clientSecret: secrets.microsoft },
        },
      };
      s = (await api.patch<{ settings: AdminSettings }>('/admin/settings', patch)).settings;
      secrets = { google: '', microsoft: '' };
      msg = { ok: true, text: 'Saved. The sign-in buttons show on the login page right away.' };
      await session.load();
    } catch (e) {
      msg = { ok: false, text: (e as Error).message };
    } finally {
      busy = false;
    }
  }

  async function testOidc(id: 'google' | 'microsoft') {
    if (!s) return;
    oidcTest[id] = null;
    oidcTest[id] = await api.post('/admin/oidc/test', { id, clientId: s.oidc[id].clientId, tenant: msMode === 'tenant' ? msTenant : msMode });
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    copied = text;
    setTimeout(() => (copied = ''), 2000);
  }

  async function save(groups: (keyof AdminSettings)[]) {
    if (!s) return;
    busy = true;
    msg = null;
    try {
      const patch: Record<string, unknown> = {};
      for (const g of groups) patch[g] = $state.snapshot(s[g]);
      if (groups.includes('plex')) (patch.plex as Record<string, unknown>).token = token;
      const r = await api.patch<{ settings: AdminSettings }>('/admin/settings', patch);
      s = r.settings;
      token = '';
      msg = { ok: true, text: 'Saved.' };
      await session.load();
      await libraries.load();
    } catch (e) {
      msg = { ok: false, text: (e as Error).message };
    } finally {
      busy = false;
    }
  }

  async function runTest() {
    if (!s) return;
    test = null;
    test = await api.post('/admin/plex/test', { url: s.plex.url, token: token || undefined });
  }

  async function startPin() {
    msg = null;
    servers = null;
    pin = await api.post<{ id: number; authUrl: string }>('/admin/plex/pin');
    window.open(pin.authUrl, 'plex-auth', 'width=600,height=700');
    poll();
  }

  async function poll() {
    if (!pin) return;
    const id = pin.id;
    for (let i = 0; i < 120 && pin?.id === id; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const r = await api.get<{ done: boolean; servers?: typeof servers }>(`/admin/plex/pin/${id}`);
        if (r.done) {
          servers = r.servers ?? [];
          pickServer = servers[0]?.index ?? 0;
          pickUrl = servers[0]?.connections[0]?.uri ?? '';
          return;
        }
      } catch (e) {
        msg = { ok: false, text: (e as Error).message };
        pin = null;
        return;
      }
    }
  }

  async function useServer() {
    if (!pin) return;
    try {
      const r = await api.post<{ settings: AdminSettings }>(`/admin/plex/pin/${pin.id}/use`, { server: pickServer, url: pickUrl });
      s = r.settings;
      pin = null;
      servers = null;
      msg = { ok: true, text: 'Connected to Plex.' };
      await session.load();
      await libraries.load();
      await runTest();
    } catch (e) {
      msg = { ok: false, text: (e as Error).message };
    }
  }

  function toggleLib(id: string, on: boolean) {
    if (!s || !test?.libraries) return;
    const current = s.plex.libraries.length ? s.plex.libraries : test.libraries.map((l) => l.id);
    const next = on ? [...new Set([...current, id])] : current.filter((x) => x !== id);
    // All selected = store "all" (empty), so new libraries show up by themselves.
    s.plex.libraries = next.length === test.libraries.length ? [] : next;
  }

  async function loadPeople() {
    users = (await api.get<{ users: UserRow[] }>('/admin/users')).users;
    allInvites = (await api.get<{ invites: InviteView[] }>('/invites?all=1')).invites;
  }

  async function setUser(u: UserRow, patch: { role?: string; disabled?: boolean }) {
    try {
      await api.patch(`/admin/users/${u.id}`, patch);
      await loadPeople();
    } catch (e) {
      msg = { ok: false, text: (e as Error).message };
    }
  }

  async function removeUser(u: UserRow) {
    if (!confirm(`Delete ${u.name} (${u.email})? Their queue and history go too.`)) return;
    await api.del(`/admin/users/${u.id}`);
    await loadPeople();
  }

  async function withdraw(code: string) {
    await api.del(`/invites/${encodeURIComponent(code)}`);
    await loadPeople();
  }

  const date = (t: number | null) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const selectedServer = $derived(servers?.find((x) => x.index === pickServer));
</script>

<div class="page-head"><h1>Admin</h1></div>

<nav class="tabs" aria-label="Admin sections">
  {#each TABS as t (t.id)}
    <a href="/admin/{t.id}" onclick={router.link} class:on={tab === t.id}>{t.label}</a>
  {/each}
</nav>

{#if msg}<p class="notice {msg.ok ? 'ok' : 'error'}" role="status">{msg.text}</p>{/if}

{#if !s}
  <div class="loading"></div>
{:else if tab === 'server'}
  <section class="card pad">
    <h2>Plex</h2>
    <p class="muted">Roam reaches Plex from inside your network and streams to people outside it. Plex itself doesn't need Remote Access.</p>

    <div class="row-gap">
      <button class="btn primary" onclick={startPin} disabled={s.plex.tokenFromEnv}>Sign in with Plex</button>
      <span class="muted small">or fill in the address and a token yourself:</span>
    </div>

    {#if pin && !servers}
      <p class="notice">Waiting for you to approve Roam in the Plex window… <a href={pin.authUrl} target="_blank" rel="noopener">Open it again</a></p>
    {/if}
    {#if servers}
      <div class="notice stack">
        {#if !servers.length}
          <p>This Plex account has no servers.</p>
        {:else}
          <label class="field">
            <span>Server</span>
            <select bind:value={pickServer} onchange={() => (pickUrl = selectedServer?.connections[0]?.uri ?? '')}>
              {#each servers as sv (sv.index)}<option value={sv.index}>{sv.name}{sv.owned ? '' : ' (shared with you)'}</option>{/each}
            </select>
          </label>
          <label class="field">
            <span>Address Roam uses to reach it</span>
            <select bind:value={pickUrl}>
              {#each selectedServer?.connections ?? [] as c (c.uri)}<option value={c.uri}>{c.uri}{c.local ? ' (local network)' : ''}</option>{/each}
            </select>
            <input bind:value={pickUrl} placeholder="http://192.168.1.20:32400" />
            <small class="muted">Pick the local one, e.g. your Synology's IP with port 32400. You can type your own.</small>
          </label>
          <button class="btn primary" onclick={useServer}>Use this server</button>
        {/if}
      </div>
    {/if}

    <label class="field">
      <span>Plex address {s.plex.urlFromEnv ? '(set by PLEX_URL on the server)' : ''}</span>
      <input bind:value={s.plex.url} placeholder="http://192.168.1.20:32400" disabled={s.plex.urlFromEnv} />
    </label>
    <label class="field">
      <span>Token {s.plex.tokenFromEnv ? '(set by PLEX_TOKEN on the server)' : s.plex.hasToken ? '(saved: leave empty to keep it)' : ''}</span>
      <input type="password" bind:value={token} placeholder={s.plex.hasToken ? '••••••••••••' : 'X-Plex-Token'} autocomplete="off" disabled={s.plex.tokenFromEnv} />
    </label>
    <div class="row-gap">
      <button class="btn" onclick={runTest}>Test connection</button>
      <button class="btn primary" onclick={() => save(['plex'])} disabled={busy}>Save</button>
    </div>
    {#if test}
      {#if test.ok}
        <p class="notice ok"><span class="dot green"></span> Connected to <strong>{test.server?.name}</strong> (Plex {test.server?.version}).</p>
      {:else}
        <p class="notice error"><span class="dot red"></span> {test.error}</p>
      {/if}
    {/if}

    {#if test?.ok && test.libraries}
      <h3>Music libraries to show</h3>
      {#if !test.libraries.length}<p class="muted">Plex has no music libraries.</p>{/if}
      {#each test.libraries as l (l.id)}
        <label class="check">
          <input type="checkbox" checked={!s.plex.libraries.length || s.plex.libraries.includes(l.id)} onchange={(e) => toggleLib(l.id, e.currentTarget.checked)} />
          <span>{l.title}</span>
        </label>
      {/each}
    {/if}
    <label class="check"><input type="checkbox" bind:checked={s.plex.scrobble} /><span>Tell Plex what was played<small class="muted">Keeps play counts and “recently played” in Plex and Plexamp right.</small></span></label>
    <div><button class="btn primary" onclick={() => save(['plex'])} disabled={busy}>Save</button></div>
  </section>

  <section class="card pad">
    <h2>JPlayers</h2>
    <p class="muted">
      Your Raspberry Pi players play from the same Plex library. With the hub's address here, they show up under “Play on” in the player:
      Roam hands them the queue (mixes and radio too) and works as their remote, also from outside the house.
      Needs jplayer with <code>/plex/play-keys</code> (November 28, 2026 or newer).
    </p>
    <label class="field">
      <span>JPlayer hub address (empty = off)</span>
      <input bind:value={s.jplayer.hubUrl} placeholder="https://home.jplay.cloud or http://192.168.1.x:8090" />
      <small class="muted">Roam's server must reach it and the players (port 8080) on the home network.</small>
    </label>
    <label class="field">
      <span>Who may play on them</span>
      <select bind:value={s.jplayer.who}>
        <option value="admins">Admins only</option>
        <option value="everyone">Everyone with an account</option>
      </select>
    </label>
    <div class="row-gap">
      <button class="btn" onclick={testHub} disabled={!s.jplayer.hubUrl}>Find players</button>
      <button class="btn primary" onclick={() => save(['jplayer'])} disabled={busy}>Save</button>
    </div>
    {#if jpTest}
      {#if jpTest.ok}
        <p class="notice ok">
          {#if jpTest.players?.length}Found {jpTest.players.map((p) => `${p.name}${p.room && p.room !== p.name ? ` (${p.room})` : ''}${p.online ? '' : ' – offline'}`).join(', ')}.
          {:else}The hub answered, but knows no players.{/if}
        </p>
      {:else}
        <p class="notice error">{jpTest.error}</p>
      {/if}
    {/if}
  </section>
{:else if tab === 'look'}
  <section class="card pad">
    <h2>Name & look</h2>
    <div class="two">
      <label class="field"><span>Logo: plain part</span><input bind:value={s.branding.prefix} maxlength="8" placeholder="J" /></label>
      <label class="field"><span>Logo: accent part (also the page title)</span><input bind:value={s.branding.name} maxlength="24" /></label>
    </div>
    <label class="field"><span>Tagline (login page)</span><input bind:value={s.branding.tagline} maxlength="120" /></label>
    <label class="field">
      <span>Default theme</span>
      <select bind:value={s.branding.defaultTheme}>
        <option value="dark">Dark</option>
        <option value="light">Light</option>
        <option value="retro">Retro</option>
        <option value="auto">Follow device</option>
      </select>
    </label>
    <div class="field">
      <span>Default accent colour</span>
      <div class="row-gap">
        <input type="color" value={s.branding.accent || '#10b981'} oninput={(e) => (s!.branding.accent = e.currentTarget.value)} class="color" />
        <button class="btn small" onclick={() => (s!.branding.accent = '')}>Theme's own</button>
        <span class="muted small">{s.branding.accent || 'theme default (emerald)'}</span>
      </div>
    </div>
    <p class="muted small">Everyone can still choose their own theme and accent in Settings.</p>
    <div><button class="btn primary" onclick={() => save(['branding'])} disabled={busy}>Save</button></div>
  </section>
{:else if tab === 'streaming'}
  <section class="card pad">
    <h2>Streaming</h2>
    <label class="check"><input type="checkbox" bind:checked={s.streaming.allowOriginal} /><span>Allow original files<small class="muted">FLAC and other files as they are: best sound, most data (about 1 MB a minute for CD quality).</small></span></label>
    <label class="field">
      <span>Default quality</span>
      <select bind:value={s.streaming.defaultQuality}>
        <option value="low">Low</option>
        <option value="medium">Medium</option>
        <option value="high">High</option>
        {#if s.streaming.allowOriginal}<option value="original">Original</option>{/if}
      </select>
    </label>
    <label class="field">
      <span>Format for converted streams</span>
      <select bind:value={s.streaming.format}>
        <option value="mp3">MP3 (plays everywhere)</option>
        <option value="aac">AAC (better at low bitrates)</option>
        <option value="opus">Opus (best at low bitrates; older iPhones can't play it)</option>
      </select>
    </label>
    <div class="three">
      <label class="field"><span>Low (kbps)</span><input type="number" min="32" max="512" bind:value={s.streaming.bitrates.low} /></label>
      <label class="field"><span>Medium (kbps)</span><input type="number" min="32" max="512" bind:value={s.streaming.bitrates.medium} /></label>
      <label class="field"><span>High (kbps)</span><input type="number" min="32" max="512" bind:value={s.streaming.bitrates.high} /></label>
    </div>
    <p class="muted small">MP3/AAC files already at or below the chosen bitrate are sent as they are. Converting runs ffmpeg in the Roam pod ({transcodes} running now).</p>
    <label class="check"><input type="checkbox" bind:checked={s.streaming.allowDownload} /><span>Allow downloading original files</span></label>
    <div><button class="btn primary" onclick={() => save(['streaming'])} disabled={busy}>Save</button></div>
  </section>
{:else if tab === 'features'}
  <section class="card pad">
    <h2>Features</h2>
    <label class="check"><input type="checkbox" bind:checked={s.features.search} /><span>Search</span></label>
    <label class="check"><input type="checkbox" bind:checked={s.features.recentlyPlayed} /><span>“Recently played” on the home page</span></label>
    <label class="check"><input type="checkbox" bind:checked={s.features.turntable} /><span>Turntable on the now-playing screen<small class="muted">People can still choose the big cover instead.</small></span></label>
    <label class="check"><input type="checkbox" bind:checked={s.features.browseSongs} /><span>Songs page<small class="muted">Browse and filter every song in the library.</small></span></label>
    <label class="check"><input type="checkbox" bind:checked={s.features.genres} /><span>Genres page and genre shortcuts on Home</span></label>
    <label class="check"><input type="checkbox" bind:checked={s.features.mixes} /><span>Mixes and radio<small class="muted">Playlists made from a few choices, and endless radios from an artist, album, song, genre or mood.</small></span></label>
    <label class="check"><input type="checkbox" bind:checked={s.features.cast} /><span>Casting<small class="muted">Chromecast and Google/Nest speakers from Chrome, AirPlay from Safari. Cast devices fetch songs with signed links that expire after 12 hours.</small></span></label>
    <label class="check"><input type="checkbox" bind:checked={s.access.usersCanInvite} /><span>Everyone may invite people<small class="muted">Otherwise only admins can.</small></span></label>

    <h3>Lyrics</h3>
    <label class="check"><input type="checkbox" bind:checked={s.features.lyrics} /><span>Show lyrics<small class="muted">From Plex: <code>.lrc</code>/<code>.txt</code> files next to the songs (what LyricSync makes), embedded lyrics, or Plex's own lyrics. Timed lyrics follow the music.</small></span></label>
    <label class="check"><input type="checkbox" bind:checked={s.lyrics.lrclib} disabled={!s.features.lyrics} /><span>Look up missing lyrics at LRCLIB<small class="muted">Free online lyrics database (lrclib.net). Sends the artist, title, album and length of songs without lyrics there; answers are kept, so each song is looked up once.</small></span></label>
    <h3>Listening together</h3>
    <label class="check"><input type="checkbox" bind:checked={s.social.enabled} /><span>See what others play, listen along and jam<small class="muted">Only people with an account. Everyone chooses in Settings who sees what they play (by default: people at home, when both are at home).</small></span></label>
    <label class="field">
      <span>Home networks</span>
      <input bind:value={s.social.homeNetworks} disabled={!s.social.enabled} placeholder="192.168.1.0/24" spellcheck="false" />
      <small class="muted">An app counts as “at home” when it connects from one of these (IPv4 ranges, comma separated). For that, the address Roam sees must be the local one: at home, roam.jplay.cloud should reach the cluster directly (internal DNS or hairpin NAT that keeps the source address). Roam reads it from <code>X-Forwarded-For</code>.</small>
    </label>
    <div><button class="btn primary" onclick={() => save(['features', 'access', 'lyrics', 'social'])} disabled={busy}>Save</button></div>
  </section>
{:else if tab === 'signin'}
  <section class="card pad">
    <h2>Sign-in with Google and Microsoft</h2>
    <p class="muted">
      People can sign in with these instead of a password. New people still need an invite: they open their invite link and choose
      Google or Microsoft there. Existing accounts link them under Settings → Account.
    </p>
    {#if oidcInfo && !oidcInfo.origin.startsWith('https://')}
      <p class="notice error">Roam's address is {oidcInfo.origin}. Google and Microsoft only send people back to https addresses (localhost aside): set PUBLIC_URL to the https address first.</p>
    {/if}
  </section>

  <section class="card pad">
    <div class="prov-head">
      <h2>Google</h2>
      <label class="check"><input type="checkbox" bind:checked={s.oidc.google.enabled} disabled={s.oidc.google.fromEnv} /><span>On</span></label>
    </div>
    {#if s.oidc.google.fromEnv}<p class="notice">Set by environment variables on the server (OIDC_GOOGLE_…); those win over this form.</p>{/if}
    <details class="how">
      <summary>How to get a client ID and secret</summary>
      <ol>
        <li>Open <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Console → APIs &amp; Services → Credentials</a> (make or pick a project).</li>
        <li>If asked, set up the <strong>OAuth consent screen</strong>: External, app name "{session.site?.branding.name ?? 'Roam'}", your email. Scopes: <code>openid</code>, <code>email</code>, <code>profile</code>. Publish it (or add testers).</li>
        <li><strong>Create credentials → OAuth client ID</strong>, type <strong>Web application</strong>.</li>
        <li>Under <strong>Authorized redirect URIs</strong> add the address below. Save.</li>
        <li>Copy the <strong>Client ID</strong> and <strong>Client secret</strong> into this form.</li>
      </ol>
    </details>
    {#if oidcInfo}
      <div class="field">
        <span>Redirect URI</span>
        <div class="copyrow"><code>{oidcInfo.redirect.google}</code><button class="btn small" onclick={() => copy(oidcInfo!.redirect.google)}>{copied === oidcInfo.redirect.google ? 'Copied' : 'Copy'}</button></div>
      </div>
    {/if}
    <label class="field"><span>Client ID</span><input bind:value={s.oidc.google.clientId} placeholder="1234567890-abc….apps.googleusercontent.com" disabled={s.oidc.google.fromEnv} autocomplete="off" /></label>
    <label class="field">
      <span>Client secret {s.oidc.google.hasSecret ? '(saved: leave empty to keep it)' : ''}</span>
      <input type="password" bind:value={secrets.google} placeholder={s.oidc.google.hasSecret ? '••••••••••••' : 'GOCSPX-…'} disabled={s.oidc.google.fromEnv} autocomplete="off" />
    </label>
    <div class="row-gap">
      <button class="btn" onclick={() => testOidc('google')}>Test</button>
      <button class="btn primary" onclick={saveOidc} disabled={busy}>Save</button>
    </div>
    {#if oidcTest.google}
      <p class="notice {oidcTest.google.ok ? 'ok' : 'error'}">{oidcTest.google.ok ? `Reached Google (${oidcTest.google.issuer}). After saving, try it: Settings → Account → Link Google.` : oidcTest.google.error}</p>
    {/if}
  </section>

  <section class="card pad">
    <div class="prov-head">
      <h2>Microsoft (Entra ID)</h2>
      <label class="check"><input type="checkbox" bind:checked={s.oidc.microsoft.enabled} disabled={s.oidc.microsoft.fromEnv} /><span>On</span></label>
    </div>
    {#if s.oidc.microsoft.fromEnv}<p class="notice">Set by environment variables on the server (OIDC_MICROSOFT_…); those win over this form.</p>{/if}
    <details class="how">
      <summary>How to get a client ID and secret</summary>
      <ol>
        <li>Open <a href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noopener">Microsoft Entra admin center → App registrations</a> → <strong>New registration</strong>.</li>
        <li>Name "{session.site?.branding.name ?? 'Roam'}". <strong>Supported account types</strong>: match "Who may sign in" below (any Microsoft account = "Accounts in any organizational directory and personal Microsoft accounts").</li>
        <li><strong>Redirect URI</strong>: platform <strong>Web</strong>, the address below. Register.</li>
        <li>Copy the <strong>Application (client) ID</strong> (and the <strong>Directory (tenant) ID</strong> if only your organization may sign in).</li>
        <li><strong>Certificates &amp; secrets → New client secret</strong>, copy its <strong>Value</strong> (not the ID). Note when it expires.</li>
        <li>Optional: <strong>Token configuration → Add optional claim → ID → email</strong>, so work accounts send their email address.</li>
      </ol>
    </details>
    {#if oidcInfo}
      <div class="field">
        <span>Redirect URI</span>
        <div class="copyrow"><code>{oidcInfo.redirect.microsoft}</code><button class="btn small" onclick={() => copy(oidcInfo!.redirect.microsoft)}>{copied === oidcInfo.redirect.microsoft ? 'Copied' : 'Copy'}</button></div>
      </div>
    {/if}
    <div class="field">
      <span>Who may sign in</span>
      <select bind:value={msMode} disabled={s.oidc.microsoft.fromEnv}>
        <option value="common">Any Microsoft account (work, school and personal)</option>
        <option value="organizations">Work and school accounts only</option>
        <option value="consumers">Personal Microsoft accounts only (Outlook, Xbox…)</option>
        <option value="tenant">Only my organization (one tenant)</option>
      </select>
      {#if msMode === 'tenant'}<input bind:value={msTenant} placeholder="Directory (tenant) ID, or contoso.onmicrosoft.com" disabled={s.oidc.microsoft.fromEnv} />{/if}
    </div>
    <label class="field"><span>Application (client) ID</span><input bind:value={s.oidc.microsoft.clientId} placeholder="00000000-0000-0000-0000-000000000000" disabled={s.oidc.microsoft.fromEnv} autocomplete="off" /></label>
    <label class="field">
      <span>Client secret value {s.oidc.microsoft.hasSecret ? '(saved: leave empty to keep it)' : ''}</span>
      <input type="password" bind:value={secrets.microsoft} placeholder={s.oidc.microsoft.hasSecret ? '••••••••••••' : 'Value of the client secret'} disabled={s.oidc.microsoft.fromEnv} autocomplete="off" />
    </label>
    <div class="row-gap">
      <button class="btn" onclick={() => testOidc('microsoft')}>Test</button>
      <button class="btn primary" onclick={saveOidc} disabled={busy}>Save</button>
    </div>
    {#if oidcTest.microsoft}
      <p class="notice {oidcTest.microsoft.ok ? 'ok' : 'error'}">{oidcTest.microsoft.ok ? `Reached Microsoft (${oidcTest.microsoft.issuer}). After saving, try it: Settings → Account → Link Microsoft.` : oidcTest.microsoft.error}</p>
    {/if}
    <p class="muted small">Microsoft doesn't always mark email addresses as checked, so a Microsoft sign-in isn't joined to an existing account by email alone. Link it from Settings instead (or join with an invite).</p>
  </section>
{:else if tab === 'people'}
  <section class="card pad">
    <h2>People</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Name</th><th>Joined</th><th>Last played</th><th class="num">Plays</th><th>Role</th><th></th></tr></thead>
        <tbody>
          {#each users as u (u.id)}
            <tr class:dim={u.disabled}>
              <td><strong>{u.name}</strong><br /><span class="muted small">{u.email}{u.invitedBy ? ` · invited by ${u.invitedBy}` : ''}</span></td>
              <td class="small">{date(u.createdAt)}</td>
              <td class="small">{date(u.lastPlayAt)}</td>
              <td class="num tabular">{u.plays}</td>
              <td>
                <select class="inline" value={u.role} onchange={(e) => setUser(u, { role: e.currentTarget.value })} disabled={u.id === session.user?.id}>
                  <option value="user">Listener</option>
                  <option value="admin">Admin</option>
                </select>
              </td>
              <td class="acts">
                {#if u.id !== session.user?.id}
                  <button class="btn small" onclick={() => setUser(u, { disabled: !u.disabled })}>{u.disabled ? 'Turn on' : 'Turn off'}</button>
                  <button class="btn ghost small danger" onclick={() => removeUser(u)}>Delete</button>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <h3>All invites</h3>
    <p class="muted small">Make your own invites in <a href="/settings" onclick={router.link}>Settings</a>.</p>
    <InviteList invites={allInvites} onwithdraw={withdraw} showCreator />
  </section>
{/if}

<style>
  .tabs {
    display: flex;
    gap: 0.25rem;
    margin-bottom: 1rem;
    overflow-x: auto;
  }
  .tabs a {
    color: var(--muted);
    text-decoration: none;
    font-weight: 700;
    padding: 0.45em 0.9em;
    border-radius: 8px;
    white-space: nowrap;
  }
  .tabs a.on {
    color: var(--text);
    background: var(--card);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .notice {
    margin: 0 0 1rem;
  }
  .pad {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-width: 760px;
  }
  .pad .notice {
    margin: 0;
  }
  h2 {
    font-size: 1.25rem;
  }
  h3 {
    font-size: 1rem;
    margin-top: 0.5rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .check span {
    display: flex;
    flex-direction: column;
  }
  .check small {
    font-size: 0.8rem;
  }
  .two,
  .three {
    display: grid;
    grid-template-columns: 1fr 2fr;
    gap: 0.75rem;
  }
  .three {
    grid-template-columns: repeat(3, 1fr);
  }
  .color {
    width: 3rem !important;
    height: 2.4rem;
    padding: 0.15rem !important;
  }
  .pad + .pad {
    margin-top: 1rem;
  }
  .prov-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .how summary {
    cursor: pointer;
    font-weight: 700;
    color: var(--accent-2);
  }
  .how ol {
    margin: 0.75rem 0 0;
    padding-left: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: 0.92rem;
  }
  .copyrow {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .copyrow code {
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    white-space: nowrap;
    padding: 0.55em 0.75em;
    border-radius: 10px;
    background: var(--bg-2);
    border: 1px solid var(--line);
    font-family: ui-monospace, Consolas, monospace;
    font-size: 0.85rem;
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: left;
    padding: 0.55rem 0.5rem;
    border-top: 1px solid var(--line);
    vertical-align: middle;
  }
  th {
    font-size: 0.8rem;
    color: var(--muted);
    border-top: 0;
  }
  .num {
    text-align: right;
  }
  .acts {
    white-space: nowrap;
    text-align: right;
  }
  tr.dim {
    opacity: 0.55;
  }
  .danger {
    color: var(--danger);
  }
</style>
