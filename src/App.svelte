<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { router } from './lib/router.svelte';
  import { session } from './lib/session.svelte';
  import { player } from './lib/player.svelte';
  import { libraries } from './lib/library.svelte';
  import { cast } from './lib/cast.svelte';
  import { jplayers } from './lib/jplayer.svelte';
  import Shell from './lib/ui/Shell.svelte';
  import Login from './pages/Login.svelte';
  import Register from './pages/Register.svelte';
  import Home from './pages/Home.svelte';
  import Albums from './pages/Albums.svelte';
  import Album from './pages/Album.svelte';
  import Artists from './pages/Artists.svelte';
  import Artist from './pages/Artist.svelte';
  import Search from './pages/Search.svelte';
  import Songs from './pages/Songs.svelte';
  import Genres from './pages/Genres.svelte';
  import Mixes from './pages/Mixes.svelte';
  import MixBuilder from './pages/MixBuilder.svelte';
  import Settings from './pages/Settings.svelte';
  import Admin from './pages/Admin.svelte';
  import Jam from './pages/Jam.svelte';
  import { live } from './lib/live.svelte';
  import './lib/jam.svelte';

  let booting = $state(true);
  const PUBLIC = ['/login', '/register'];

  onMount(async () => {
    await session.load();
    player.initMediaSession();
    // The start page (Settings) when opening the app fresh.
    const start = session.prefs?.startPage;
    if (session.user && router.path === '/' && start && start !== 'home') router.go(`/${start}`, true);
    booting = false;
  });

  // Route guard.
  $effect(() => {
    if (booting) return;
    const isPublic = PUBLIC.includes(router.path);
    if (!session.user && !isPublic) {
      const next = router.path === '/' ? '' : `?next=${encodeURIComponent(router.path)}`;
      router.go(`/login${next}`, true);
    } else if (session.user && isPublic) {
      router.go('/', true);
    } else if (session.user && router.path.startsWith('/admin') && !session.isAdmin) {
      router.go('/', true);
    }
  });

  // Once logged in: libraries and the remembered queue.
  $effect(() => {
    const id = session.user?.id;
    const configured = session.site?.configured;
    untrack(() => {
      if (id && configured) {
        void libraries.load();
        void player.restore().then(() => {
          if (session.site?.jplayer?.on) void jplayers.resume();
        });
        if (session.site?.features.cast !== false) cast.init();
        if (session.site?.social?.enabled) live.start();
      } else live.stop();
    });
  });

  // Keyboard shortcuts (Settings can turn them off).
  function onKey(e: KeyboardEvent) {
    if (!session.user || session.prefs?.shortcuts === false || e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target as HTMLElement;
    if (el.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === ' ' && !el.closest('button, a')) {
      e.preventDefault();
      player.toggle();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey) void player.nextTrack();
      else player.skipBy(10);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (e.shiftKey) void player.prevTrack();
      else player.skipBy(-10);
    } else if (e.key === 'm' || e.key === 'M') {
      player.toggleMute();
    } else if (e.key === '/' && session.site?.features.search !== false) {
      e.preventDefault();
      player.expanded = false;
      router.go('/search');
    }
  }

  const seg = $derived(router.path.split('/'));
</script>

<svelte:window onkeydown={onKey} />

{#if booting}
  <div class="boot" aria-busy="true"></div>
{:else if router.path === '/login'}
  <Login />
{:else if router.path === '/register'}
  <Register />
{:else if !session.user}
  <div class="boot"></div>
{:else}
  <Shell>
    {#if !session.site?.configured && !router.path.startsWith('/admin') && router.path !== '/settings'}
      <div class="setup card">
        <h1>No music server yet</h1>
        {#if session.isAdmin}
          <p>Connect your Plex server to start listening.</p>
          <a class="btn primary big" href="/admin/server" onclick={router.link}>Connect Plex</a>
        {:else}
          <p class="muted">An admin still has to connect the music server. Try again later.</p>
        {/if}
      </div>
    {:else if libraries.error && !router.path.startsWith('/admin') && router.path !== '/settings'}
      <p class="notice error">{libraries.error}</p>
    {:else if router.path === '/'}
      <Home />
    {:else if router.path === '/albums'}
      <Albums />
    {:else if seg[1] === 'album' && seg[2]}
      {#key seg[2]}<Album id={seg[2]} />{/key}
    {:else if router.path === '/artists'}
      <Artists />
    {:else if seg[1] === 'artist' && seg[2]}
      {#key seg[2]}<Artist id={seg[2]} />{/key}
    {:else if router.path === '/songs' && session.site?.features.browseSongs !== false}
      <Songs />
    {:else if router.path === '/genres' && session.site?.features.genres !== false}
      <Genres />
    {:else if router.path === '/mixes' && session.site?.features.mixes !== false}
      <Mixes />
    {:else if seg[1] === 'mix' && seg[2] && session.site?.features.mixes !== false}
      {#key router.path + router.query.get('preset')}<MixBuilder id={seg[2] === 'new' ? null : seg[2]} />{/key}
    {:else if seg[1] === 'jam' && session.site?.social?.enabled}
      {#key seg[2]}<Jam id={seg[2] || null} />{/key}
    {:else if router.path === '/search'}
      <Search />
    {:else if router.path === '/settings'}
      <Settings />
    {:else if router.path.startsWith('/admin')}
      <Admin />
    {:else}
      <p class="empty">Nothing here. <a href="/" onclick={router.link}>Go home</a>.</p>
    {/if}
  </Shell>
{/if}

<style>
  .boot {
    min-height: 100vh;
  }
  .setup {
    margin: 3rem auto;
    max-width: 520px;
    padding: 2rem;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    align-items: center;
  }
</style>
