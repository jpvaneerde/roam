<script lang="ts">
  import { toast } from '../toast.svelte';
</script>

{#if toast.message}
  <div class="toast notice {toast.kind === 'error' ? 'error' : 'ok'}" role="status">{toast.message}</div>
{/if}

<style>
  .toast {
    position: fixed;
    left: 50%;
    translate: -50% 0;
    bottom: calc(96px + var(--tabbar-h, 0px));
    z-index: 60;
    background: var(--bg-2);
    box-shadow: var(--shadow);
    font-weight: 600;
    max-width: min(90vw, 520px);
    animation: pop 0.2s ease-out;
  }
  @keyframes pop {
    from {
      opacity: 0;
      translate: -50% 10px;
    }
  }
</style>
