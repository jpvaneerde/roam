<script lang="ts">
  // A "…" button with a small menu.
  import Icon from './Icon.svelte';

  type Item = { label: string; icon?: string; run: () => void; hidden?: boolean };
  let { items, label = 'More' }: { items: Item[]; label?: string } = $props();
  let open = $state(false);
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
    <div class="menu card" role="menu">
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
</style>
