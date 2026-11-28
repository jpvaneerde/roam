# Roam — notes for Claude

- Part of JP's JPlay family: keep the JPlay look (src/app.css variables, Logo bars + wordmark, Record turntable).
  Reference app: jpvaneerde/jplaycloud.
- Stack: Svelte 5 (runes) + Vite, Node 22+/24 server with Hono and node:sqlite, run with `--experimental-strip-types`
  (so server TS must be erasable: no parameter properties, enums or namespaces).
- Every new site setting goes in `server/settings.ts` DEFAULTS (+ `src/pages/Admin.svelte`); every personal one in
  `server/prefs.ts` DEFAULT_PREFS (+ `src/lib/server.ts` Prefs + `src/pages/Settings.svelte`).
- Music sources implement `server/sources/types.ts` MusicSource. Plex tokens never go to the browser.
- JPlayers (jpvaneerde/jplayer) are driven through their REST API (server/jplayers.ts); fake ones:
  `npm run dev:mock-jplayer`.
- Test against the mock: `npm run dev:mock-plex` (token `mock-token`). `npm run check` must pass.
- Images build on GHCR (amd64); manifests live in jpvaneerde/argocd under apps/roam. The build pins each new
  `sha-…` tag there (secret ARGOCD_REPO_TOKEN) and Argo CD auto-syncs it.
