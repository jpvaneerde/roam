<script lang="ts">
  import AuthLayout from '../lib/ui/AuthLayout.svelte';
  import SsoButtons from '../lib/ui/SsoButtons.svelte';
  import { api, type Me } from '../lib/server';
  import { router } from '../lib/router.svelte';
  import { session } from '../lib/session.svelte';

  let email = $state('');
  let password = $state('');
  let error = $state<string | null>(router.query.get('error'));
  let busy = $state(false);
  let bootstrap = $state(false);
  const next = $derived(router.query.get('next'));

  $effect(() => {
    api.get<{ bootstrap: boolean }>('/auth/info').then((r) => (bootstrap = r.bootstrap)).catch(() => {});
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = null;
    try {
      await api.post<{ user: Me }>('/auth/login', { email, password });
      await session.load();
      router.go(next && next.startsWith('/') && !next.startsWith('//') ? next : '/', true);
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<AuthLayout>
  <h1>Log in</h1>
  {#if error}<p class="notice error" role="alert">{error}</p>{/if}
  <form onsubmit={submit}>
    <label class="field"><span>Email</span><input type="email" autocomplete="email" bind:value={email} required /></label>
    <label class="field"><span>Password</span><input type="password" autocomplete="current-password" bind:value={password} required /></label>
    <button class="btn primary big" type="submit" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
  </form>
  <SsoButtons providers={session.providers} verb="Log in" />
  <p class="foot muted">
    {#if bootstrap}
      First time here? <a href="/register" onclick={router.link}>Create the admin account</a>.
    {:else}
      Got an invite? <a href="/register" onclick={router.link}>Create your account</a>.
    {/if}
  </p>
</AuthLayout>

<style>
  h1 {
    font-size: 1.8rem;
    margin-bottom: 1.25rem;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .notice {
    margin: 0 0 1rem;
  }
  .foot {
    margin: 1.25rem 0 0;
    font-size: 0.9rem;
  }
</style>
