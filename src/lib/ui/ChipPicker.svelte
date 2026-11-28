<script lang="ts">
  // Pick any number of values from a list, as chips. Long lists get a search box and "show all".
  let {
    options,
    selected,
    onchange,
    format = (v: string) => v,
  }: { options: string[]; selected: string[]; onchange: (v: string[]) => void; format?: (v: string) => string } = $props();

  let find = $state('');
  let all = $state(false);
  const LIMIT = 18;
  const shown = $derived.by(() => {
    const f = find.trim().toLowerCase();
    let list = f ? options.filter((o) => format(o).toLowerCase().includes(f)) : options;
    // Selected ones always stay visible.
    if (!all && !f && list.length > LIMIT) list = [...new Set([...selected.filter((s) => options.includes(s)), ...list.slice(0, LIMIT)])];
    return list;
  });

  function toggle(v: string) {
    onchange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  }
</script>

{#if options.length > LIMIT}
  <input class="find" type="search" bind:value={find} placeholder="Find…" aria-label="Find in list" />
{/if}
<div class="chips">
  {#each shown as o (o)}
    <button class="chip" class:on={selected.includes(o)} aria-pressed={selected.includes(o)} onclick={() => toggle(o)}>{format(o)}</button>
  {/each}
  {#if !find && options.length > LIMIT}
    <button class="chip more" onclick={() => (all = !all)}>{all ? 'Fewer' : `All ${options.length}`}</button>
  {/if}
  {#if !options.length}<span class="muted small">None in this library</span>{/if}
</div>

<style>
  .find {
    max-width: 240px;
    padding: 0.35em 0.7em !important;
    font-size: 0.85rem;
    margin-bottom: 0.4rem;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .chip {
    font-size: 0.82rem;
    font-weight: 700;
    padding: 0.3em 0.75em;
    border-radius: 999px;
    background: var(--bg-2);
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .chip:hover {
    color: var(--text);
  }
  .chip.on {
    background: var(--accent);
    border-color: transparent;
    color: var(--accent-ink);
  }
  .chip.more {
    border-style: dashed;
  }
  .small {
    font-size: 0.85rem;
  }
</style>
