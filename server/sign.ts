// Signed links for streams and pictures, for devices that don't have the login cookie:
// a Chromecast or AirPlay speaker fetches the song itself. A link works for one user, one
// resource, until it expires; turning the user off or deleting them stops it too.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { get, run } from './db.ts';

let secret: Buffer | null = null;
function key(): Buffer {
  if (secret) return secret;
  const row = get<{ value: string }>("SELECT value FROM settings WHERE key = 'signing-secret'");
  if (row) secret = Buffer.from(JSON.parse(row.value), 'base64');
  else {
    secret = randomBytes(32);
    run("INSERT INTO settings (key, value) VALUES ('signing-secret', ?)", JSON.stringify(secret.toString('base64')));
  }
  return secret;
}

const mac = (data: string) => createHmac('sha256', key()).update(data).digest('base64url').slice(0, 32);

/** Query parameters that let `userId` fetch `resource` for `hours`. */
export function signature(resource: string, userId: string, hours = 12): string {
  const exp = Math.floor(Date.now() / 1000) + hours * 3600;
  return `uid=${encodeURIComponent(userId)}&exp=${exp}&sig=${mac(`${resource}|${userId}|${exp}`)}`;
}

/** The user id when the link's signature is good, otherwise null. */
export function verify(resource: string, q: { uid?: string; exp?: string; sig?: string }): string | null {
  if (!q.uid || !q.exp || !q.sig) return null;
  if (Number(q.exp) * 1000 < Date.now()) return null;
  const want = Buffer.from(mac(`${resource}|${q.uid}|${q.exp}`));
  const got = Buffer.from(q.sig);
  return want.length === got.length && timingSafeEqual(want, got) ? q.uid : null;
}
