// An endlessly scrolling list from a paged API (/albums, /artists, /tracks).

import { api, type Page } from './server';

export class Browser<T> {
  items = $state<T[]>([]);
  total = $state(0);
  loading = $state(false);
  error = $state<string | null>(null);
  done = $derived(!this.loading && this.items.length >= this.total);
  private seq = 0;
  private base = '';

  /** Start over with a new address (endpoint + query, without start/size). */
  reset(base: string) {
    this.base = base;
    this.seq++;
    this.items = [];
    this.total = 0;
    this.loading = false;
    void this.more();
  }

  async more(size = 60) {
    if (this.loading || !this.base) return;
    const my = this.seq;
    this.loading = true;
    try {
      const sep = this.base.includes('?') ? '&' : '?';
      const r = await api.get<Page<T>>(`${this.base}${sep}start=${this.items.length}&size=${size}`);
      if (my !== this.seq) return;
      this.items = [...this.items, ...r.items];
      this.total = r.total;
      this.error = null;
    } catch (e) {
      if (my === this.seq) this.error = (e as Error).message;
    } finally {
      if (my === this.seq) this.loading = false;
    }
  }
}
