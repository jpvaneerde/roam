<script lang="ts">
  // Calls `more` when it scrolls into view (infinite lists).
  let { more, active = true }: { more: () => void; active?: boolean } = $props();
  let el: HTMLDivElement;

  $effect(() => {
    if (!active) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  });
</script>

<div bind:this={el} class="sentinel" aria-hidden="true"></div>

<style>
  .sentinel {
    height: 1px;
  }
</style>
