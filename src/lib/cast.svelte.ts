// Google Cast (Chromecast, Google/Nest speakers, TVs with Cast): Chrome on Android and desktop.
// The cast device plays a queue of signed song links by itself (the phone can sleep); Roam keeps
// that queue topped up and follows along. Uses Google's Default Media Receiver.

import { api, type Track } from './server';
import { player, type RemoteTarget } from './player.svelte';
import { IOS } from './outputs.svelte';
import { toast } from './toast.svelte';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
declare global {
  interface Window {
    __onGCastApiAvailable?: (ok: boolean) => void;
    cast?: Any;
    chrome?: Any;
  }
}

const SDK = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
/** How many songs the cast device holds at once (more are added as it plays). */
const WINDOW = 15;

interface BatchItem {
  id: string;
  url: string;
  contentType: string;
  mode: 'direct' | 'transcode';
  art: string | null;
}

class Cast implements RemoteTarget {
  /** The Cast SDK loaded (Chrome, not on iOS). */
  supported = $state(false);
  /** A cast device is around. */
  available = $state(false);
  active = $state(false);
  connecting = $state(false);
  device = $state('');

  private ctx: Any = null;
  private rp: Any = null;
  private rpc: Any = null;
  /** Track ids loaded on the device, in order. */
  private loaded: string[] = [];
  private modes = new Map<string, 'direct' | 'transcode'>();
  private loading = false;
  private resyncTimer: number | undefined;
  private appending = false;
  /** Checks that the device really starts after we load something. */
  private watchdog: number | undefined;
  private started_ok = false;
  private warned = false;

  init() {
    if (this.ctx || IOS || !/Chrome|Chromium|Edg\//.test(navigator.userAgent) || !window.isSecureContext) return;
    window.__onGCastApiAvailable = (ok) => {
      if (ok) this.setup();
    };
    const s = document.createElement('script');
    s.src = SDK;
    s.async = true;
    document.head.appendChild(s);
  }

  private get chrome() {
    return window.chrome;
  }

  private setup() {
    const f = window.cast.framework;
    this.ctx = f.CastContext.getInstance();
    this.ctx.setOptions({
      receiverApplicationId: this.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: this.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
    });
    this.supported = true;
    this.ctx.addEventListener(f.CastContextEventType.CAST_STATE_CHANGED, (e: Any) => {
      this.available = e.castState !== f.CastState.NO_DEVICES_AVAILABLE;
      this.connecting = e.castState === f.CastState.CONNECTING;
    });
    this.ctx.addEventListener(f.CastContextEventType.SESSION_STATE_CHANGED, (e: Any) => {
      if (e.sessionState === f.SessionState.SESSION_STARTED) this.started(false);
      if (e.sessionState === f.SessionState.SESSION_RESUMED) this.started(true);
      if (e.sessionState === f.SessionState.SESSION_ENDED) this.ended();
    });
    this.rp = new f.RemotePlayer();
    this.rpc = new f.RemotePlayerController(this.rp);
    this.rpc.addEventListener(f.RemotePlayerEventType.ANY_CHANGE, () => this.sync());
  }

  /** Pick a device (Chrome's own device list). */
  async choose() {
    if (!this.ctx) return;
    try {
      await this.ctx.requestSession();
    } catch (e) {
      if (e !== 'cancel') toast.show("Couldn't connect to that device.", 'error');
    }
  }

  stop() {
    this.ctx?.endCurrentSession(true);
  }

  private session() {
    return this.ctx?.getCurrentSession();
  }

  private media() {
    return this.session()?.getMediaSession();
  }

  private started(resumed: boolean) {
    this.active = true;
    this.device = this.session()?.getCastDevice()?.friendlyName ?? 'cast device';
    // A resumed session may still be playing our queue: follow it instead of starting over.
    const playingOurs = resumed && this.rp?.mediaInfo?.customData?.roam;
    player.attachRemote(this, !!playingOurs);
    if (playingOurs) this.loaded = player.upcoming(player.index, WINDOW).map((t) => t.id);
  }

  private ended() {
    clearTimeout(this.watchdog);
    this.active = false;
    this.device = '';
    this.loaded = [];
    player.detachRemote();
  }

  /** The app came back to the front: ask the device for its status. */
  wake() {
    try {
      this.media()?.getStatus?.(null, () => this.sync(), () => {});
    } catch {
      /* the events will tell */
    }
    this.sync();
  }

  /** Follow what the device reports. */
  private sync() {
    if (!this.active || !this.rp) return;
    const state = this.rp.playerState as string | null;
    if (state === 'PLAYING' || state === 'BUFFERING' || state === 'PAUSED') this.started_ok = true;
    const idle = this.media()?.idleReason as string | undefined;
    if (state === 'IDLE' && idle === 'ERROR') this.failed();
    player.remoteState({
      position: this.rp.currentTime ?? 0,
      playing: state === 'PLAYING' || state === 'BUFFERING',
      buffering: state === 'BUFFERING',
    });
    const id = this.rp.mediaInfo?.customData?.trackId as string | undefined;
    if (id) {
      player.remoteAt(id);
      void this.topUp();
    }
  }

  private async items(tracks: Track[]): Promise<Any[]> {
    const { items } = await api.post<{ items: BatchItem[] }>('/play/batch', { ids: tracks.map((t) => t.id), thumbs: tracks.map((t) => t.thumb), q: 'cast' });
    const byId = new Map(items.map((i) => [i.id, i]));
    const m = this.chrome.cast.media;
    return tracks.flatMap((t) => {
      const info = byId.get(t.id);
      if (!info) return [];
      this.modes.set(t.id, info.mode);
      const mi = new m.MediaInfo(info.url, info.contentType);
      mi.streamType = m.StreamType.BUFFERED;
      mi.duration = t.duration / 1000;
      const md = new m.MusicTrackMediaMetadata();
      md.title = t.title;
      md.artist = t.artist;
      md.albumName = t.album;
      if (t.index) md.trackNumber = t.index;
      if (info.art) md.images = [new this.chrome.cast.Image(info.art)];
      mi.metadata = md;
      mi.customData = { roam: true, trackId: t.id };
      const qi = new m.QueueItem(mi);
      qi.autoplay = true;
      qi.preloadTime = 15;
      return [qi];
    });
  }

  /** The device didn't play what we sent: almost always it can't fetch the song from Roam. */
  private failed() {
    if (this.warned) return;
    this.warned = true;
    toast.show(
      `${this.device || 'The cast device'} couldn't play the song. It downloads it from ${location.origin} by itself, so that address must work from your home network (Chromecasts use Google's DNS, 8.8.8.8). See Roam's README → Casting.`,
      'error',
    );
  }

  private watch() {
    clearTimeout(this.watchdog);
    this.started_ok = false;
    this.warned = false;
    this.watchdog = window.setTimeout(() => {
      if (this.active && !this.started_ok) this.failed();
    }, 15_000);
  }

  /** Send the queue: the current way (LoadRequest with queueData), else the older queueLoad. */
  private async send(items: Any[], at: number, autoplay: boolean) {
    const sess = this.session();
    const m = this.chrome.cast.media;
    try {
      const req = new m.LoadRequest(items[0].media);
      req.autoplay = autoplay;
      if (at > 0) req.currentTime = at;
      const q = new m.QueueData();
      q.items = items;
      q.startIndex = 0;
      q.repeatMode = m.RepeatMode.OFF;
      req.queueData = q;
      const err = await sess.loadMedia(req);
      if (err) throw err;
    } catch (first) {
      console.warn('Cast loadMedia with a queue failed, trying queueLoad:', first);
      const req = new m.QueueLoadRequest(items);
      req.startIndex = 0;
      req.repeatMode = m.RepeatMode.OFF;
      await new Promise<void>((resolve, reject) => sess.getSessionObj().queueLoad(req, () => resolve(), (e: Any) => reject(e)));
    }
  }

  /* ---------- RemoteTarget ---------- */

  async loadFrom(index: number, at: number, autoplay: boolean) {
    const sess = this.session();
    if (!sess) return;
    const tracks = player.upcoming(index, WINDOW);
    if (!tracks.length) return;
    this.loading = true;
    try {
      const items = await this.items(tracks);
      if (!items.length) throw new Error('Nothing to cast.');
      const start = at > 0 && this.modes.get(tracks[0].id) === 'direct' ? at : 0;
      if (start) items[0].startTime = start;
      this.watch();
      await this.send(items, start, true);
      this.loaded = tracks.map((t) => t.id);
      if (!autoplay) this.pause();
    } catch (e) {
      clearTimeout(this.watchdog);
      const why = (e as { description?: string; code?: string })?.description ?? (e as { code?: string })?.code ?? (e as Error)?.message ?? String(e);
      toast.show(`Casting failed: ${why}`, 'error');
    } finally {
      this.loading = false;
    }
  }

  /** Near the end of what the device holds: add the next songs (radio adds more to the queue too). */
  private async topUp() {
    if (this.loading || this.appending) return;
    const cur = player.current?.id;
    const at = cur ? this.loaded.indexOf(cur) : -1;
    if (at < 0 || this.loaded.length - at > 4) return;
    const lastId = this.loaded.at(-1);
    const lastIndex = player.queue.findIndex((t, i) => i >= player.index && t.id === lastId);
    const next = lastIndex >= 0 ? player.upcoming(lastIndex + 1, WINDOW) : [];
    const media = this.media();
    if (!next.length || !media) return;
    this.appending = true;
    try {
      const items = await this.items(next);
      await new Promise<void>((resolve, reject) => media.queueInsertItems(new this.chrome.cast.media.QueueInsertItemsRequest(items), () => resolve(), reject));
      this.loaded.push(...next.map((t) => t.id));
      if (this.loaded.length > 200) this.loaded = this.loaded.slice(-100);
    } catch {
      /* try again on the next update */
    } finally {
      this.appending = false;
    }
  }

  play() {
    if (this.rp?.isPaused) this.rpc.playOrPause();
  }

  pause() {
    if (this.rp && !this.rp.isPaused) this.rpc.playOrPause();
  }

  seek(t: number) {
    if (!this.rp) return;
    const id = player.current?.id;
    if (id && this.modes.get(id) === 'transcode') {
      // A converted stream can't jump; start it again from there.
      void this.loadFrom(player.index, 0, true);
      toast.show("This song is converted while it plays, so it can't jump while casting.");
      return;
    }
    this.rp.currentTime = t;
    this.rpc.seek();
  }

  setVolume(v: number) {
    if (!this.rp) return;
    this.rp.volumeLevel = v;
    this.rpc.setVolumeLevel();
  }

  setMuted(m: boolean) {
    if (this.rp && this.rp.isMuted !== m) this.rpc.muteOrUnmute();
  }

  /** The queue changed: if what the device holds is now wrong, load it again from where it is. */
  resync() {
    clearTimeout(this.resyncTimer);
    this.resyncTimer = window.setTimeout(() => {
      if (!this.active) return;
      if (!player.current) {
        this.media()?.stop?.(null, () => {}, () => {});
        return;
      }
      const want = player.upcoming(player.index, this.loaded.length || WINDOW).map((t) => t.id);
      const from = this.loaded.indexOf(player.current.id);
      const have = from >= 0 ? this.loaded.slice(from, from + want.length) : [];
      if (want.join() !== have.join()) void this.loadFrom(player.index, player.position, player.playing);
    }, 400);
  }
}

export const cast = new Cast();
