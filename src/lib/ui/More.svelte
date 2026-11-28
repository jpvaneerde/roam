<script lang="ts">
  // A "…" button with a small menu; on phones the menu is a sheet from the bottom.
  import Icon from './Icon.svelte';

  type Item = { label: string; icon?: string; run: () => void; hidden?: boolean };
  let { items, label = 'More', title = '', open = $bindable(false) }: { items: Item[]; label?: string; title?: string; open?: boolean } = $props();
  let root: HTMLDivElement;

  function onDoc(e: MouseEvent) {
    if (open && !root.contains(e.target as Node)) open = false;
  }
</script>

<svelte:document onclick={onDoc} onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<div class="more" bind:this={root}>
  <button class="btn ghost small icon" aria-label={label} aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>
    <Icon name="more" />
  </button>
  {#if open}
    <button class="scrim" aria-label="Close" onclick={() => (open = false)}></button>
    <div class="menu card" role="menu">
      {#if title}<div class="sheet-title">{title}</div>{/if}
      {#each items.filter((i) => !i.hidden) as item (item.label)}
        <button
          role="menuitem"
          onclick={() => {
            open = false;
            item.run();
          }}>
          {#if item.icon}<Icon name={item.icon} />{/if}
          {item.label}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .more {
    position: relative;
  }
  .icon {
    padding: 0.35em 0.5em;
  }
  .scrim {
    display: none;
  }
  .menu {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    z-index: 30;
    min-width: 200px;
    padding: 0.35rem;
    display: flex;
    flex-direction: column;
    background: var(--bg-2);
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    text-align: left;
    padding: 0.55em 0.75em;
    border-radius: 8px;
    font-weight: 600;
    font-size: 0.9rem;
  }
  .menu button:hover {
    background: var(--card-hover);
  }
  .sheet-title {
    display: none;
  }
  /* Phones: a sheet from the bottom with big rows. */
  @media (max-width: 760px), (pointer: coarse) and (max-width: 1024px) {
    .scrim {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 70;
      background: rgba(0, 0, 0, 0.45);
      animation: fade 0.15s;
    }
    .menu {
      position: fixed;
      left: 0;
      right: 0;
      top: auto;
      bottom: 0;
      z-index: 71;
      border-radius: 18px 18px 0 0;
      padding: 0.5rem 0.5rem calc(0.75rem + env(safe-area-inset-bottom));
      animation: up 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .menu::before {
      content: '';
      width: 40px;
      height: 4px;
      border-radius: 2px;
      background: var(--line);
      align-self: center;
      margin: 0.25rem 0 0.5rem;
    }
    .sheet-title {
      display: block;
      font-weight: 800;
      padding: 0.25rem 0.9rem 0.6rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .menu button {
      padding: 0.95em 0.9em;
      font-size: 1rem;
    }
  }
  @keyframes up {
    from {
      transform: translateY(100%);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
