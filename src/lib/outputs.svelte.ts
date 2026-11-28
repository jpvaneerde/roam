// Where the sound can go besides this device: AirPlay (Safari) and the Remote Playback API
// (other browsers). Google Cast lives in cast.svelte.ts. No imports: the player uses this.

export const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const SAFARI = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);

class Outputs {
  airplayAvailable = $state(false);
  airplayActive = $state(false);
  remoteAvailable = $state(false);
  remoteActive = $state(false);
}

export const outputs = new Outputs();

type AirPlayElement = HTMLAudioElement & { webkitCurrentPlaybackTargetIsWireless?: boolean; webkitShowPlaybackTargetPicker?: () => void };

/** Hook an <audio> up to AirPlay and Remote Playback. */
export function watchOutputs(el: HTMLAudioElement) {
  const a = el as AirPlayElement;
  el.setAttribute('x-webkit-airplay', 'allow');
  el.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => {
    outputs.airplayAvailable = (e as Event & { availability?: string }).availability === 'available';
  });
  el.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
    outputs.airplayActive = !!a.webkitCurrentPlaybackTargetIsWireless;
  });
  const remote = (el as HTMLMediaElement & { remote?: RemotePlayback }).remote;
  if (remote && !SAFARI) {
    remote.watchAvailability((ok) => (outputs.remoteAvailable = ok)).catch(() => {});
    remote.onconnect = () => (outputs.remoteActive = true);
    remote.ondisconnect = () => (outputs.remoteActive = false);
  }
}

export function showAirPlay(el: HTMLAudioElement | null) {
  (el as AirPlayElement | null)?.webkitShowPlaybackTargetPicker?.();
}

export function promptRemote(el: HTMLAudioElement | null) {
  return (el as (HTMLMediaElement & { remote?: RemotePlayback }) | null)?.remote?.prompt();
}
