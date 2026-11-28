class Toast {
  message = $state<string | null>(null);
  kind = $state<'ok' | 'error'>('ok');
  private timer: number | undefined;

  show(message: string, kind: 'ok' | 'error' = 'ok') {
    this.message = message;
    this.kind = kind;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => (this.message = null), kind === 'error' ? 6000 : 2800);
  }
}

export const toast = new Toast();
