<script lang="ts">
  // "Play on…": this device, your JPlayers, Google Cast (Chrome), AirPlay (Safari) or the browser's
  // own Remote Playback. Opens a list; on phones it slides up from the bottom.
  import { cast } from '../cast.svelte';
  import { jplayers, type JPlayerInfo } from '../jplayer.svelte';
  import { outputs, promptRemote, showAirPlay } from '../outputs.svelte';
  import { player } from '../player.svelte';
  import { session } from '../session.svelte';
  import Icon from './Icon.svelte';
  import { jam } from '../jam.svelte';

  let { size = '1.2em', label = false }: { size?: string; label?: boolean } = $props();
  let open = $state(false);

  const castOn = $derived(session.site?.features.cast !== false);
  const jplayersOn = $derived(!!session.site?.jplayer?.on && (session.site.jplayer.who === 'everyone' || session.isAdmin));
  const castKind = $derived(cast.supported && (cast.available || cast.active) ? 'cast' : outputs.airplayAvailable ? 'airplay' : outputs.remoteAvailable ? 'remote' : null);
  // Hosting a jam on this device: "Play on" moves the jam.
  const jamJP = $derived(jam.jam?.output.kind === 'jplayer' ? jam.jam.output : null);
  const elsewhere = $derived(jamJP?.name ?? jplayers.active?.name ?? (cast.active ? cast.device : outputs.airplayActive ? 'AirPlay' : outputs.remoteActive ? 'another device' : null));
  const show = $derived(jplayersOn || (castOn && (castKind || elsewhere)));
  const title = $derived(elsewhere ? `Playing on ${elsewhere}` : 'Play on…');

  function toggle() {
    open = !open;
    if (open && jplayersOn) void jplayers.refresh(true);
  }

  function here() {
    open = false;
    if (jamJP && jam.jam) {
      void jam.toHere();
      return;
    }
    if (jplayers.active) {
      const at = player.position;
      const wasPlaying = player.playing;
      jplayers.disconnect(true);
      player.position = at;
      if (wasPlaying) void player.play();
    } else if (cast.active) cast.stop();
  }

  async function pick(p: JPlayerInfo) {
    open = false;
    if (cast.active) cast.stop();
    if (jam.jam) {
      if (jplayers.active) jplayers.disconnect(false);
      await jam.toJPlayer(p.id);
      return;
    }
    await jplayers.connect(p);
  }

  async function other() {
    open = false;
    if (jamJP && jam.jam) await jam.toHere();
    if (jplayers.active) jplayers.disconnect(true);
    if (castKind === 'cast') void cast.choose();
    else if (castKind === 'airplay') showAirPlay(player.audioElement);
    else if (castKind === 'remote') promptRemote(player.audioElement)?.catch(() => {});
  }
</script>

<svelte:document onkeydown={(e) => e.key === 'Escape' && (open = false)} />

{#if show}
  <div class="wrap">
    <button class="btn ghost small cast" class:on={!!elsewhere} class:busy={cast.connecting} onclick={toggle} aria-label={title} {title} aria-expanded={open}>
      <Icon name={jplayers.active ? 'speaker' : castKind === 'airplay' && !jplayersOn ? 'airplay' : 'cast'} {size} />
      {#if label}<span>{elsewhere ?? 'Play on'}</span>{/if}
    </button>
    {#if open}
      <button class="scrim" aria-label="Close" onclick={() => (open = false)}></button>
      <div class="menu card" role="menu" aria-label="Play on">
        <div class="sheet-title">Play on</div>
        <button role="menuitem" class:on={!elsewhere} onclick={here}>
          <Icon name="phone" /> <span class="txt"><strong>This device</strong></span>
          {#if !elsewhere}<Icon name="check" />{/if}
        </button>
        {#if jplayersOn}
          {#if jplayers.error}<p class="err">{jplayers.error}</p>{/if}
          {#each jplayers.list as p (p.id)}
            <button role="menuitem" class:on={(jamJP?.id ?? jplayers.active?.id) === p.id} disabled={!p.online} onclick={() => pick(p)}>
              <Icon name="speaker" />
              <span class="txt">
                <strong>{p.name}</strong>
                <small class="muted">
                  {#if !p.online}Offline
                  {:else if p.playing && p.title}{p.source === 'plex' ? '' : `${p.source} · `}{p.title}{p.artist ? ` · ${p.artist}` : ''}
                  {:else}{p.room && p.room !== p.name ? p.room : 'JPlayer'}{/if}
                </small>
              </span>
              {#if (jamJP?.id ?? jplayers.active?.id) === p.id}<Icon name="check" />{/if}
            </button>
          {/each}
          {#if !jplayers.list.length && !jplayers.error}<p class="muted small pad">Looking for JPlayers…</p>{/if}
        {/if}
        {#if castOn && castKind}
          <button role="menuitem" class:on={cast.active || outputs.airplayActive} onclick={other}>
            <Icon name={castKind === 'airplay' ? 'airplay' : 'cast'} />
            <span class="txt"><strong>{castKind === 'cast' ? (cast.active ? cast.device : 'Chromecast or speaker…') : castKind === 'airplay' ? 'AirPlay…' : 'Other device…'}</strong></span>
            {#if cast.active || outputs.airplayActive}<Icon name="check" />{/if}
          </button>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .wrap {
    position: relative;
  }
  .cast.on {
    color: var(--accent-2);
  }
  .busy {
    animation: blink 1s ease-in-out infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0.4;
    }
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: transparent;
  }
  .menu {
    position: absolute;
    right: 0;
    bottom: calc(100% + 8px);
    z-index: 71;
    min-width: 290px;
    padding: 0.4rem;
    display: flex;
    flex-direction: column;
    background: var(--bg-2);
    text-align: left;
  }
  :global(.np) .menu {
    bottom: auto;
    top: calc(100% + 8px);
  }
  .sheet-title {
    font-weight: 800;
    padding: 0.4rem 0.75rem 0.5rem;
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.65em 0.75em;
    border-radius: 10px;
    text-align: left;
  }
  .menu button:hover:not(:disabled) {
    background: var(--card-hover);
  }
  .menu button.on {
    color: var(--accent-2);
  }
  .menu button:disabled {
    opacity: 0.45;
  }
  .txt {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .txt small {
    font-size: 0.8rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .err {
    color: var(--danger);
    font-size: 0.85rem;
    padding: 0.25rem 0.75rem;
    margin: 0;
  }
  .small {
    font-size: 0.85rem;
  }
  .pad {
    padding: 0.25rem 0.75rem;
    margin: 0;
  }
  @media (max-width: 760px), (pointer: coarse) and (max-width: 1024px) {
    .scrim {
      background: rgba(0, 0, 0, 0.45);
    }
    .menu,
    :global(.np) .menu {
      position: fixed;
      left: 0;
      right: 0;
      top: auto;
      bottom: 0;
      border-radius: 18px 18px 0 0;
      padding: 0.5rem 0.5rem calc(0.75rem + env(safe-area-inset-bottom));
      animation: up 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .menu button {
      padding: 0.9em 0.85em;
      font-size: 1rem;
    }
  }
  @keyframes up {
    from {
      transform: translateY(100%);
    }
  }
</style>
