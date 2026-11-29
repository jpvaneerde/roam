<script lang="ts">
  import type { Snippet } from 'svelte';
  import { router } from '../router.svelte';
  import { session } from '../session.svelte';
  import { player } from '../player.svelte';
  import { libraries } from '../library.svelte';
  import Logo from './Logo.svelte';
  import Icon from './Icon.svelte';
  import PlayerBar from './PlayerBar.svelte';
  import NowPlaying from './NowPlaying.svelte';
  import Toast from './Toast.svelte';
  import LiveBand from './LiveBand.svelte';

  let { children }: { children: Snippet } = $props();

  // Phones: the Back button/gesture closes now playing instead of leaving the page.
  let pushed = false;
  $effect(() => {
    if (player.expanded && !pushed) {
      history.pushState({ ...(history.state ?? {}), np: true }, '');
      pushed = true;
    } else if (!player.expanded && pushed) {
      pushed = false;
      if (history.state?.np) history.back();
    }
    document.documentElement.classList.toggle('np-open', player.expanded);
  });
  function onPop() {
    if (pushed) {
      pushed = false;
      player.expanded = false;
    }
  }

  const links = $derived([
    { href: '/', label: 'Home', icon: 'home' },
    { href: '/albums', label: 'Albums', icon: 'album' },
    { href: '/artists', label: 'Artists', icon: 'artist' },
    ...(session.site?.features.browseSongs !== false ? [{ href: '/songs', label: 'Songs', icon: 'song', desktop: true }] : []),
    ...(session.site?.features.genres !== false ? [{ href: '/genres', label: 'Genres', icon: 'tag', desktop: true }] : []),
    ...(session.site?.features.mixes !== false ? [{ href: '/mixes', label: 'Mixes', icon: 'spark' }] : []),
    ...(session.site?.features.search !== false ? [{ href: '/search', label: 'Search', icon: 'search' }] : []),
  ] as { href: string; label: string; icon: string; desktop?: boolean }[]);

  function active(href: string) {
    if (href === '/') return router.path === '/';
    if (href === '/albums') return router.path.startsWith('/album');
    if (href === '/artists') return router.path.startsWith('/artist');
    if (href === '/mixes') return router.path.startsWith('/mix');
    return router.path.startsWith(href);
  }
</script>

<div class="shell" class:has-player={!!player.current}>
  <header>
    <a href="/" onclick={router.link} class="logo"><Logo /></a>
    <nav aria-label="Main" class="top-nav">
      {#each links as l (l.href)}
        <a href={l.href} onclick={router.link} class:on={active(l.href)} aria-current={active(l.href) ? 'page' : undefined}>{l.label}</a>
      {/each}
    </nav>
    <div class="right">
      {#if libraries.list.length > 1}
        <select aria-label="Library" value={libraries.current} onchange={(e) => session.setPrefs({ library: e.currentTarget.value })}>
          {#each libraries.list as l (l.id)}<option value={l.id}>{l.title}</option>{/each}
        </select>
      {/if}
      {#if session.isAdmin}
        <a class="btn ghost small" href="/admin" onclick={router.link} class:on={router.path.startsWith('/admin')} title="Admin" aria-label="Admin"><Icon name="shield" /></a>
      {/if}
      <a class="btn ghost small" href="/settings" onclick={router.link} class:on={router.path === '/settings'} title="Settings" aria-label="Settings"><Icon name="settings" /></a>
    </div>
  </header>
  <main>
    <LiveBand />
    {@render children()}
  </main>
  <nav aria-label="Main" class="tabbar">
    {#each links.filter((l) => !l.desktop) as l (l.href)}
      <a href={l.href} onclick={router.link} class:on={active(l.href)} aria-current={active(l.href) ? 'page' : undefined}>
        <Icon name={l.icon} size="1.35em" />
        <span>{l.label}</span>
      </a>
    {/each}
  </nav>
</div>

<svelte:window onpopstate={onPop} />

<PlayerBar />
{#if player.expanded}<NowPlaying />{/if}
<Toast />

<style>
  .shell {
    max-width: 1320px;
    margin: 0 auto;
    padding: 0 20px 48px;
  }
  .shell.has-player {
    padding-bottom: 120px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 14px 0;
    position: sticky;
    top: 0;
    z-index: 15;
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
  }
  .logo {
    color: inherit;
    font-size: 15px;
  }
  .top-nav {
    display: flex;
    gap: 0.25rem;
    flex: 1;
  }
  .top-nav a {
    color: var(--muted);
    text-decoration: none;
    font-weight: 700;
    padding: 0.4em 0.8em;
    border-radius: 8px;
  }
  .top-nav a:hover {
    color: var(--text);
    background: var(--card);
  }
  .top-nav a.on {
    color: var(--text);
    background: var(--card);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .right {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-left: auto;
  }
  .right select {
    width: auto;
    padding: 0.35em 0.6em;
    font-size: 0.9rem;
  }
  .right a.on {
    color: var(--accent-2);
  }
  .tabbar {
    display: none;
  }
  @media (max-width: 760px) {
    :global(:root) {
      --tabbar-h: calc(58px + env(safe-area-inset-bottom));
    }
    .shell {
      padding: 0 14px calc(var(--tabbar-h) + 24px);
    }
    .shell.has-player {
      padding-bottom: calc(var(--tabbar-h) + 96px);
    }
    .top-nav {
      display: none;
    }
    header {
      padding: calc(10px + env(safe-area-inset-top)) 0 10px;
    }
    .tabbar {
      display: flex;
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 19;
      height: var(--tabbar-h);
      padding-bottom: env(safe-area-inset-bottom);
      background: color-mix(in srgb, var(--bg-2) 92%, transparent);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border-top: 1px solid var(--line);
    }
    .tabbar a {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      font-size: 0.7rem;
      font-weight: 700;
      color: var(--muted);
      text-decoration: none;
    }
    .tabbar a.on {
      color: var(--accent-2);
    }
  }
</style>
