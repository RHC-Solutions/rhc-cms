import { deleteSecret, getSecret, setSecrets } from '@adminpanel/lib/env';

/**
 * Zoho CRM connection, shared by the Integrations card (sign-in, test) and any
 * host code that sends records to Zoho.
 *
 * Sign-in is Zoho's OAuth "server-based application" flow: the admin saves the
 * client ID and secret from api-console.zoho.com, presses Connect with Zoho,
 * approves in Zoho, and the callback stores the refresh token. Access tokens
 * last an hour and are kept only in memory. No token is ever returned to the
 * browser or written to a log.
 */

export const ZOHO_DATA_CENTERS = [
  { value: 'com', label: 'United States (zoho.com)' },
  { value: 'eu', label: 'Europe (zoho.eu)' },
  { value: 'in', label: 'India (zoho.in)' },
  { value: 'com.au', label: 'Australia (zoho.com.au)' },
  { value: 'jp', label: 'Japan (zoho.jp)' },
  { value: 'ca', label: 'Canada (zohocloud.ca)' },
  { value: 'sa', label: 'Saudi Arabia (zoho.sa)' },
  { value: 'com.cn', label: 'China (zoho.com.cn)' },
] as const;

/**
 * Read and write leads, add notes, read the organization (for the test), send
 * an email to a lead, read its delivery status and the allowed from addresses.
 * A connection made before a scope was added keeps working without it; press
 * Connect with Zoho again to grant the new ones.
 */
export const ZOHO_SCOPES = [
  'ZohoCRM.modules.leads.ALL',
  'ZohoCRM.modules.notes.CREATE',
  'ZohoCRM.org.READ',
  'ZohoCRM.send_mail.leads.CREATE',
  'ZohoCRM.modules.emails.READ',
  'ZohoCRM.settings.emails.READ',
].join(',');

const TIMEOUT_MS = 10_000;

function dataCenter(): string {
  const dc = getSecret('ZOHO_DATA_CENTER') || 'com';
  return ZOHO_DATA_CENTERS.some((d) => d.value === dc) ? dc : 'com';
}

/** Canada runs on zohocloud.ca; every other region is zoho.<dc>. */
export function zohoAccountsUrl(dc = dataCenter()): string {
  return dc === 'ca' ? 'https://accounts.zohocloud.ca' : `https://accounts.zoho.${dc}`;
}

export function zohoApiUrl(dc = dataCenter()): string {
  return dc === 'ca' ? 'https://www.zohoapis.ca' : `https://www.zohoapis.${dc}`;
}

/** The data center an accounts server belongs to (accounts.zoho.eu → 'eu'), or null. */
export function dataCenterOfAccountsServer(url: string): string | null {
  if (!isZohoAccountsServer(url)) return null;
  const host = new URL(url).hostname;
  const dc = host === 'accounts.zohocloud.ca' ? 'ca' : host.replace(/^accounts\.zoho\./, '');
  return ZOHO_DATA_CENTERS.some((d) => d.value === dc) ? dc : null;
}

/** Zoho names the API host of the account in every token answer; accept only Zoho's own. */
function zohoApiDomain(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    const known = ZOHO_DATA_CENTERS.some((d) => u.hostname === new URL(zohoApiUrl(d.value)).hostname);
    return u.protocol === 'https:' && !u.port && known ? u.origin : null;
  } catch {
    return null;
  }
}

/** Only Zoho's own accounts servers may receive the client secret. */
export function isZohoAccountsServer(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /^accounts\.(zoho\.[a-z.]{2,6}|zohocloud\.ca)$/.test(u.hostname);
  } catch {
    return false;
  }
}

export interface ZohoStatus {
  /** Client ID and secret are saved. */
  configured: boolean;
  /** A refresh token is saved. */
  connected: boolean;
  dataCenter: string;
}

export function getZohoStatus(): ZohoStatus {
  return {
    configured: Boolean(getSecret('ZOHO_CLIENT_ID') && getSecret('ZOHO_CLIENT_SECRET')),
    connected: Boolean(getSecret('ZOHO_REFRESH_TOKEN')),
    dataCenter: dataCenter(),
  };
}

/**
 * A token works only in its own data center: calling zohoapis.com with a
 * zoho.eu account's token answers INVALID_TOKEN ("invalid oauth token"). So the
 * API host is the one Zoho named with the token, and sign-in saves the data
 * center the account came back from.
 */
let cached: { token: string; refreshToken: string; expires: number; apiUrl: string } | null = null;

async function tokenRequest(server: string, params: Record<string, string>) {
  const res = await fetch(`${server}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data: any = await res.json().catch(() => ({}));
  // Zoho answers 200 with {"error": "..."} for a bad code or token.
  if (!res.ok || data?.error || !data?.access_token) {
    throw new Error(`Zoho sign-in failed: ${data?.error || `HTTP ${res.status}`}`);
  }
  return data as { access_token: string; refresh_token?: string; expires_in?: number; api_domain?: string };
}

/** Swap the code from the Connect callback for tokens and keep the refresh token. */
export async function finishZohoSignIn(code: string, redirectUri: string, accountsServer?: string): Promise<void> {
  const clientId = getSecret('ZOHO_CLIENT_ID');
  const clientSecret = getSecret('ZOHO_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new Error('Save the client ID and client secret first.');
  const server = accountsServer && isZohoAccountsServer(accountsServer) ? accountsServer.replace(/\/+$/, '') : zohoAccountsUrl();
  const data = await tokenRequest(server, {
    grant_type: 'authorization_code',
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    code,
  });
  if (!data.refresh_token) {
    throw new Error('Zoho returned no refresh token. Remove this app\'s access in your Zoho account and connect again.');
  }
  // The account's own data center, so refreshes and API calls go there too.
  const dc = dataCenterOfAccountsServer(server);
  setSecrets(dc ? { ZOHO_REFRESH_TOKEN: data.refresh_token, ZOHO_DATA_CENTER: dc } : { ZOHO_REFRESH_TOKEN: data.refresh_token });
  cached = {
    token: data.access_token,
    refreshToken: data.refresh_token,
    expires: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000,
    apiUrl: zohoApiDomain(data.api_domain) || zohoApiUrl(dc || undefined),
  };
}

/** Forget the connection here, and ask Zoho to revoke it (best effort). */
export async function disconnectZoho(): Promise<void> {
  const refreshToken = getSecret('ZOHO_REFRESH_TOKEN');
  cached = null;
  deleteSecret('ZOHO_REFRESH_TOKEN');
  if (!refreshToken) return;
  try {
    await fetch(`${zohoAccountsUrl()}/oauth/v2/token/revoke?${new URLSearchParams({ token: refreshToken })}`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    /* removed here either way */
  }
}

/** A valid access token and the API host it works on, refreshed when needed. Throws when not connected. */
async function zohoSession(): Promise<{ token: string; apiUrl: string }> {
  const refreshToken = getSecret('ZOHO_REFRESH_TOKEN');
  const clientId = getSecret('ZOHO_CLIENT_ID');
  const clientSecret = getSecret('ZOHO_CLIENT_SECRET');
  if (!refreshToken || !clientId || !clientSecret) throw new Error('Zoho CRM is not connected.');
  if (cached && cached.refreshToken === refreshToken && cached.expires > Date.now()) return cached;
  const data = await tokenRequest(zohoAccountsUrl(), {
    grant_type: 'refresh_token',
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });
  cached = {
    token: data.access_token,
    refreshToken,
    expires: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000,
    apiUrl: zohoApiDomain(data.api_domain) || zohoApiUrl(),
  };
  return cached;
}

/** A valid access token, refreshed when needed. Throws when not connected. */
export async function getZohoAccessToken(): Promise<string> {
  return (await zohoSession()).token;
}

/** Call the Zoho CRM REST API (v8). `path` starts with a slash, e.g. '/Leads/upsert'. */
export async function zohoCrm(method: string, path: string, body?: unknown): Promise<Response> {
  const { token, apiUrl } = await zohoSession();
  return fetch(`${apiUrl}/crm/v8${path}`, {
    method,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}
