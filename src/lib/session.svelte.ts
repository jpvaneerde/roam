import { api, ApiError, type Me, type Prefs, type Provider, type Site } from './server';
import { applyLook, lookFrom } from './look';

class Session {
  user = $state<Me | null>(null);
  site = $state<Site | null>(null);
  identities = $state<{ provider: string; email: string | null }[]>([]);
  providers = $state<Provider[]>([]);
  loaded = $state(false);

  isAdmin = $derived(this.user?.role === 'admin');
  prefs = $derived(this.user?.prefs);

  async load() {
    try {
      const r = await api.get<{ user: Me; identities: Session['identities']; providers: Provider[]; site: Site }>('/me');
      this.user = r.user;
      this.identities = r.identities;
      this.providers = r.providers;
      this.site = r.site;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) console.error(e);
      this.user = null;
      // Not logged in: still fetch the branding for the login page.
      const info = await api.get<{ site: Site; providers: Provider[] }>('/auth/info').catch(() => null);
      if (info) {
        this.site = info.site;
        this.providers = info.providers;
      }
    }
    this.applyLook();
    this.applyTitle();
    this.loaded = true;
  }

  applyLook() {
    applyLook(lookFrom(this.user?.prefs ?? null, this.site));
  }

  applyTitle() {
    if (this.site) document.title = this.site.branding.name;
  }

  /** Change some of my settings: applied right away, saved in the background. */
  async setPrefs(patch: Partial<Prefs>) {
    if (!this.user) return;
    this.user.prefs = { ...this.user.prefs, ...patch };
    this.applyLook();
    const r = await api.patch<{ user: Me }>('/me', { prefs: patch });
    this.user.prefs = r.user.prefs;
  }

  async logout() {
    await api.post('/auth/logout').catch(() => {});
    this.user = null;
    this.applyLook();
  }
}

export const session = new Session();
