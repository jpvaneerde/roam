// Settings that must be known at start-up come from environment variables (see README).
// Everything else (Plex connection, branding, streaming, features) is set by an admin in the app
// and stored in the database: see settings.ts.

const env = process.env;

export const PORT = Number(env.PORT || 8080);
export const PUBLIC_URL = (env.PUBLIC_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
export const DATA_DIR = env.DATA_DIR || './data';
export const STATIC_DIR = env.STATIC_DIR || './dist';
/** This email becomes admin; it may register without an invite while no admin exists. */
export const ADMIN_EMAIL = (env.ADMIN_EMAIL || '').trim().toLowerCase();
export const INVITE_DAYS = Number(env.INVITE_DAYS || 14);
export const SESSION_DAYS = Number(env.SESSION_DAYS || 90);
export const SECURE_COOKIES = PUBLIC_URL.startsWith('https://');
export const PUBLIC_ORIGIN = new URL(PUBLIC_URL).origin;
/** Optional: preset the Plex connection (the admin page can change it; env wins when set). */
export const PLEX_URL = (env.PLEX_URL || '').replace(/\/$/, '');
export const PLEX_TOKEN = env.PLEX_TOKEN || '';
/** ffmpeg binary used for transcoding. */
export const FFMPEG = env.FFMPEG || 'ffmpeg';
/** Most transcodes running at once (each is one ffmpeg process). */
export const MAX_TRANSCODES = Number(env.MAX_TRANSCODES || 6);
/**
 * How many proxies in front of Roam add themselves to X-Forwarded-For (the ingress: 1). The
 * client's address is that many entries from the right; anything further left was sent by the
 * client itself and can't be trusted. 0: use the connection's own address.
 */
export const TRUSTED_PROXIES = Math.max(0, Number(env.TRUSTED_PROXIES ?? 1) || 0);

export interface OidcProviderConfig {
  id: string;
  label: string;
  issuer: string; // used for discovery
  clientId: string;
  clientSecret: string;
  scopes: string;
  /** Microsoft "common"/"organizations": the token issuer contains the user's tenant id */
  multiTenant?: boolean;
}

export function googleProvider(clientId: string, clientSecret: string): OidcProviderConfig {
  return { id: 'google', label: 'Google', issuer: 'https://accounts.google.com', clientId, clientSecret, scopes: 'openid email profile' };
}

export function microsoftProvider(clientId: string, clientSecret: string, tenant: string): OidcProviderConfig {
  return {
    id: 'microsoft',
    label: 'Microsoft',
    issuer: `https://login.microsoftonline.com/${tenant}/v2.0`,
    clientId,
    clientSecret,
    scopes: 'openid email profile',
    // "common"/"organizations": the token's issuer names the user's own tenant.
    multiTenant: ['common', 'organizations'].includes(tenant),
  };
}

function providers(): OidcProviderConfig[] {
  const list: OidcProviderConfig[] = [];
  if (env.OIDC_GOOGLE_CLIENT_ID && env.OIDC_GOOGLE_CLIENT_SECRET) {
    list.push(googleProvider(env.OIDC_GOOGLE_CLIENT_ID, env.OIDC_GOOGLE_CLIENT_SECRET));
  }
  if (env.OIDC_MICROSOFT_CLIENT_ID && env.OIDC_MICROSOFT_CLIENT_SECRET) {
    list.push(microsoftProvider(env.OIDC_MICROSOFT_CLIENT_ID, env.OIDC_MICROSOFT_CLIENT_SECRET, env.OIDC_MICROSOFT_TENANT || 'common'));
  }
  // Any other OIDC provider (Authentik, Keycloak, Zitadel, …):
  // OIDC_PROVIDERS='[{"id":"authentik","label":"Authentik","issuer":"https://…","clientId":"…","clientSecret":"…"}]'
  if (env.OIDC_PROVIDERS) {
    try {
      for (const p of JSON.parse(env.OIDC_PROVIDERS)) {
        if (p.id && p.issuer && p.clientId) list.push({ scopes: 'openid email profile', label: p.id, clientSecret: '', ...p });
      }
    } catch (e) {
      console.error('OIDC_PROVIDERS is not valid JSON, ignoring it:', (e as Error).message);
    }
  }
  return list;
}

/** Sign-in providers set by environment variables (the admin page can add Google and Microsoft too). */
export const ENV_OIDC_PROVIDERS = providers();
