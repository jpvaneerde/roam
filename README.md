# Roam

Your own music library, anywhere: a web player for the music on your Plex server, part of the JPlay family
(JPlay, JPlaying Now, JPanic). Runs at **roam.jplay.cloud**.

Roam talks to Plex inside your network with an admin's token and streams to the browser. Plex never has to be
reachable from the internet, and listeners never see the token. Everyone gets their own account (invite-only,
like JPlay), their own look and their own queue that follows them between devices.

## What it does

- **Browse**: home (saved views, genres, recently played / recently added), albums, artists, songs, genres &
  decades / styles / moods / labels / countries, album and artist pages, search. Infinite scrolling.
- **Filter & sort** (Albums, Artists, Songs): title search, artist / album name contains, any of several genres,
  styles, moods, labels, countries and decades, a year range, played / never played, minimum rating, recently
  added; sort by date added, title, artist, album, year, release date, most played, last played, rating, length
  or random, either direction. Filters live in the address, so Back works and views can be shared. **Save a
  view** to get it on your home page. Genres, labels and years on album and artist pages link to filtered lists.
- **Lyrics**: from Plex (`.lrc` / `.txt` files next to the songs — what LyricSync makes — embedded lyrics or
  Plex's own). Timed lyrics follow the music and you can tap a line to jump there; plain lyrics scroll.
  Optionally looks up missing lyrics at [LRCLIB](https://lrclib.net) (admin switch, off by default; answers are
  cached).
- **Play**: a queue with play next / add to queue / reorder (drag or move up) / remove, shuffle and repeat,
  seeking, the next track loaded early so there's no gap, keyboard shortcuts, lock-screen and headphone controls
  (Media Session), a turntable now-playing screen with the cover as the record label.
- **Mixes**: playlists made from a few choices, picked fresh every time you play them.
  1. *Start from* artists, genres, moods, your favourites (rated 4★+ and most played) or anything;
  2. *How adventurous*: familiar (mostly your start and songs you play), mix it up, or discover (mostly similar
     artists and songs you haven't played);
  3. *Era* (decades); 4. *Length*. More options: same artist at most N times, leave out what you played in the
  last day/week/month, only 4★+, and the order (shuffled with no artist twice in a row, oldest or newest first).
  The builder shows the choices as one sentence and every picked song with the reason it was picked ("Similar to
  …", "Played 12 times", "new to you"). Save mixes (they show on Home), or save a list to Plex as a playlist
  (admins; lands in the Plex owner's account, e.g. for Plexamp). Quick mixes: Surprise me, Your favourites,
  Something new, Time machine.
- **Radio**: an endless mix from an artist, album, song, genre, mood or any mix. Starts with ~15 songs and adds
  20 more whenever about 6 are left, leaving out what it already played. "Similar" comes from Plex's similar
  artists (when they're in your library) and artists sharing a style or genre.
- **JPlayers** ([jpvaneerde/jplayer](https://github.com/jpvaneerde/jplayer), the Raspberry Pi players in the
  house): **Play on** lists them (from the JPlayer hub, with what each one plays now). Roam hands the player the
  queue as Plex track keys — mixes and radio too, topped up as it plays — and becomes its remote: play/pause, seek,
  skip (it jumps within the player's queue), volume, from anywhere, also outside the house (Roam's server talks to
  the players on the home network). When someone switches the player to radio, CD or Spotify, Roam lets go and says
  so. Admin → Music server → JPlayers: the hub's address and who may use them (admins or everyone). Needs jplayer
  with `POST /api/v1/plex/play-keys` and `/plex/queue/append` (28 Nov 2026).
- **Casting**: Google Cast (Chromecast, Google/Nest speakers, TVs with Cast) from Chrome on Android and computers,
  AirPlay from Safari on iPhone/iPad/Mac, and the browser's own Remote Playback elsewhere. With Google Cast the
  device plays a queue of signed song links by itself (your phone can sleep) and Roam keeps it topped up, radio
  included; play/pause, seek, skip, volume and the queue all control the device. Cast devices get the original
  file when they can play it.
- **Phones**: install it to the home screen (icons, standalone). Swipe the mini player left/right to skip and up
  to open now playing; swipe down (or Back) to close it; swipe the record to skip. Long-press a song for its
  menu; menus and filters open as sheets from the bottom; drag the queue by its handle; sleep timer (15–90 min
  or end of the song); lock-screen and headphone controls. One audio element for the whole session, so iPhones
  keep playing in the background and AirPlay stays connected.
- **Streaming**: the original file (FLAC passes straight through and seeks with HTTP ranges), or converted by
  ffmpeg in the Roam pod to MP3, AAC or Opus at the bitrate for the chosen quality. Small MP3/AAC files are
  always sent as they are. Plays are reported back to Plex (optional), so Plexamp's play counts stay right.
- **Per person (Settings)**: theme (dark, light, retro, follow device), accent colour (presets or any colour),
  spacing, cover size and shape (square / rounded / record), turntable or big cover, blurred backdrop, lyrics size
  and whether they open by themselves, quality on Wi-Fi and on mobile data, preload, remembered queue, shortcuts,
  start page, default album sort, saved views, library.
- **Per site (Admin)**: Plex connection (sign in with Plex, or address + token) and which music libraries to
  show; logo words, tagline, default theme and accent; whether originals are allowed, default quality, stream
  format, bitrates for low/medium/high, downloads; search, recently played, turntable, Songs page, Genres page,
  mixes & radio, lyrics, LRCLIB lookups, who may invite; people (roles, turn off, delete) and all invites.

Filters are sent to Plex as its own filter fields (`genre=`, `decade=`, `year>>=`, `album.genre=` for songs, …).
They are tested against the mock server; if one behaves oddly on a real Plex, the mapping is in
`server/sources/plex.ts` (`FIELDS`).

## Listening together

Only for people with an account (no guests).

- **Who's listening:** Home shows what others play right now. Everyone picks in Settings who sees
  that: *people at home, when both are at home* (default), *everyone*, or *nobody*. "At home" means
  the app connects from one of the admin's **home networks** (Admin → Features, e.g.
  `192.168.1.0/24`), read from `X-Forwarded-For`: only the entry the ingress added counts
  (`TRUSTED_PROXIES`, default 1; set 2 if another proxy such as Cloudflare sits in front). At home, roam.jplay.cloud must reach the cluster
  with the phone's own address (internal DNS, or hairpin NAT: the masquerade hides it).
- **Listen along:** play what someone else plays, in step, on your own device. Doing anything
  yourself (another song, next) ends it.
- **Jams:** one queue everyone adds to ("Add to jam" / "Play next in jam"), run by Roam's server:
  the queue, what plays and the clock live there, so every device shows the same song at the same
  moment (lyrics included), and nobody's wishes wait for anyone's phone.
  - **On a JPlayer** (most reliable): the server plays it there itself — hands over the song, queues
    the next one near the end, checks every 2 s. Phones can be locked or closed.
  - **On the host's device or a Chromecast**: the host's app plays it and reports. If it goes quiet,
    the server keeps going by the songs' lengths (marked as estimated) until it's back; "Play it
    here" lets the host take it over on another device.
  - Options: who can join (home or everyone), whether others may skip/pause/seek/remove, and radio
    (server-side) so it never runs dry.
- Under the hood: one Server-Sent Events connection per open app (`/api/live`, pings every 25 s).

## How it fits together

```
browser ──https──▶ roam pod (Node: Hono API + built Svelte app, ffmpeg) ──LAN──▶ Plex on the Synology :32400
                     └─ /data/roam.db (SQLite on Longhorn): users, settings, queues, plays
```

- `server/` — the API. `sources/` holds the music-source interface (`types.ts`) and the Plex implementation
  (`plex.ts`). Another source (Navidrome/Subsonic, or Roam's own folder index) only has to implement
  `MusicSource`. `stream.ts` decides direct vs. converted and runs ffmpeg. `settings.ts` holds every site
  setting with its default; `prefs.ts` every personal one.
- `server/mixes.ts` — the mix and radio engine (rules, candidate pools, scoring, ordering), explained at the top.
- `src/` — the Svelte 5 app. `lib/player.svelte.ts` is the player, `lib/look.ts` applies theme/accent/density.
- `scripts/mock-plex.ts` — a small fake Plex server with test tones, for development and CI.

## Casting: when a Chromecast stays silent

The phone only tells the Chromecast what to play; the Chromecast downloads the songs from `PUBLIC_URL`
(roam.jplay.cloud) itself, with signed links. So that address must work **from the Chromecast**:

1. **Public DNS.** Chromecasts usually ask Google's DNS (8.8.8.8), not your router. Check from any PC:
   `nslookup roam.jplay.cloud 8.8.8.8` must give an address (the record at Strato, not only a static DNS record
   on the MikroTik).
2. **Reaching your public IP from inside.** If that address is your public IP, the router must send traffic from the
   home network to it back in (hairpin NAT). On the MikroTik: the port-443 `dstnat` rule should match
   `dst-address=<public IP>` (not only `in-interface=WAN`), plus a `srcnat` `masquerade` rule for LAN→LAN traffic.
   Test from a PC at home: `curl -I https://roam.jplay.cloud/healthz`, with your normal DNS and with
   `--resolve roam.jplay.cloud:443:<public IP>`.
3. **The pod log** shows every song a cast device fetches:
   `kubectl -n roam logs deploy/roam | grep "fetched by a Chromecast"`. Nothing there after casting = the Chromecast
   never reached Roam (1 or 2). Lines there but no sound = tell Claude what they say.

## Run it locally

```sh
npm install
npm run dev:mock-plex                 # fake Plex on :32400, token "mock-token" (needs ffmpeg)
npm run dev:server                    # API on :8787 (ADMIN_EMAIL defaults to admin@example.com)
npm run dev                           # app on http://127.0.0.1:5173
npm run dev:mock-jplayer              # optional: a fake JPlayer hub (:8090) with two players
```

Register with the admin email, then on **Admin → Music server** enter `http://127.0.0.1:32400` and `mock-token`
(or your real Plex).

## Settings at start-up (environment)

Everything else is on the admin page.

| Variable | Default | |
| --- | --- | --- |
| `PUBLIC_URL` | `http://127.0.0.1:5173` | The address people use, e.g. `https://roam.jplay.cloud`. |
| `ADMIN_EMAIL` | none | This email may register without an invite and becomes admin. |
| `DATA_DIR` | `./data` | Where `roam.db` lives. |
| `PLEX_URL`, `PLEX_TOKEN` | none | Optional: preset Plex (wins over the admin page). |
| `FFMPEG` | `ffmpeg` | The ffmpeg binary. |
| `MAX_TRANSCODES` | `6` | Most converted streams at once. |
| `SESSION_DAYS` | `90` | How long a login lasts. |
| `INVITE_DAYS` | `14` | How long an invite works. |
| `OIDC_GOOGLE_CLIENT_ID` / `_SECRET` | none | Sign in with Google (or set it on Admin → Sign-in; these win). Redirect URI: `PUBLIC_URL/api/auth/oidc/google/callback` |
| `OIDC_MICROSOFT_CLIENT_ID` / `_SECRET`, `OIDC_MICROSOFT_TENANT` | none, `common` | Sign in with Microsoft. |
| `OIDC_PROVIDERS` | none | Any other OIDC provider, JSON: `[{"id","label","issuer","clientId","clientSecret"}]` |

## Deploy

GitHub Actions checks, builds, smoke-tests against the mock Plex and pushes `ghcr.io/jpvaneerde/roam` (`latest`
and `sha-…`) on every push to `main`. Then it writes the new `sha-…` tag into
`jpvaneerde/argocd` → `apps/roam/kustomization.yaml`, and Argo CD (auto-sync) rolls it out. That last step needs
a repo secret **`ARGOCD_REPO_TOKEN`**: a fine-grained GitHub token with *Contents: read and write* on
`jpvaneerde/argocd`. Without it, images are built but not rolled out (`kubectl -n roam rollout restart
deployment/roam` picks up `latest`).

The manifests live in `jpvaneerde/argocd` under `apps/roam` (Application: `applications/roam-app.yaml`);
`deploy/` here is a standalone copy for other clusters. Once:

1. DNS: `roam.jplay.cloud` at Strato, the same way as `jplay.cloud` (the certificate follows).
2. Optional single sign-on: the `roam-oidc` secret (see `apps/roam/oidc-secret.example.yaml`).
3. Open `https://roam.jplay.cloud/register`, register with the admin email, then **Admin → Music server →
   Sign in with Plex** and pick the Synology's local address (port 32400).

**Backups:** a Longhorn snapshot of `roam-data`, or a consistent copy:

```sh
kubectl -n roam exec deploy/roam -- node -e "new (require('node:sqlite').DatabaseSync)('/data/roam.db').exec(\"VACUUM INTO '/tmp/roam-backup.db'\")"
kubectl -n roam cp "$(kubectl -n roam get pod -l app=roam -o name | cut -d/ -f2)":/tmp/roam-backup.db ./roam-backup.db
```
