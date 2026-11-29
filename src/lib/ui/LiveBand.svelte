<script lang="ts">
  // A thin band at the top while listening along or in a jam.
  import { live } from '../live.svelte';
  import { router } from '../router.svelte';
  import Icon from './Icon.svelte';

  const jam = $derived(live.myJam);
</script>

{#if live.follow}
  <div class="band">
    <Icon name="headphones" size="1.1em" />
    <span>{live.follow.kind === 'jam' ? 'Hearing' : 'Listening along with'} <b>{live.follow.name}</b>{live.follow.kind === 'jam' ? ' here' : ''}</span>
    <button class="btn ghost small" onclick={() => live.stopFollow()}>Stop</button>
  </div>
{:else if jam && router.path !== `/jam/${jam.id}`}
  <a class="band" href="/jam/{jam.id}" onclick={router.link}>
    <Icon name="jam" size="1.1em" />
    <span>
      {jam.role === 'host' ? 'Hosting' : 'In'} <b>{jam.name}</b>
      {#if jam.output.name}<span class="muted"> · on {jam.output.name}</span>{/if}
      {#if jam.problem}<span class="warn"> · needs attention</span>{:else if !jam.hostOnline}<span class="warn"> · host's app closed</span>{/if}
    </span>
    <span class="go muted">Open</span>
  </a>
{/if}

<style>
  .band {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.85rem;
    margin-bottom: 1rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
    color: inherit;
    text-decoration: none;
    font-size: 0.92rem;
  }
  .band > span:first-of-type {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .warn {
    color: #f59e0b;
  }
  .go {
    font-size: 0.85rem;
  }
</style>
