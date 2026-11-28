import { api, type Library } from './server';
import { session } from './session.svelte';

/** The music libraries this site shows, and the one being browsed. */
class Libraries {
  list = $state<Library[]>([]);
  error = $state<string | null>(null);
  loaded = $state(false);

  current = $derived.by(() => {
    const want = session.prefs?.library;
    return this.list.find((l) => l.id === want)?.id ?? this.list[0]?.id ?? '';
  });

  async load() {
    try {
      this.list = (await api.get<{ libraries: Library[] }>('/libraries')).libraries;
      this.error = null;
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.loaded = true;
  }
}

export const libraries = new Libraries();
