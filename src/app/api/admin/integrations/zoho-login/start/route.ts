import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSecret } from '@adminpanel/lib/env';
import { ZOHO_SCOPES, zohoAccountsUrl } from '@adminpanel/lib/zoho-crm';
import { STATE_COOKIE, STATE_PATH, backToCard, forbidden, redirectUri } from '../shared';

/**
 * Connect with Zoho: sends the admin to Zoho's consent screen. A random state
 * value goes into a short-lived cookie and must come back on the callback.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  const clientId = getSecret('ZOHO_CLIENT_ID');
  if (!clientId || !getSecret('ZOHO_CLIENT_SECRET')) {
    return backToCard(request, 'error:Save the client ID and client secret first.');
  }
  const state = randomBytes(24).toString('base64url');
  const url = new URL(`${zohoAccountsUrl()}/oauth/v2/auth`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('scope', ZOHO_SCOPES);
  url.searchParams.set('redirect_uri', redirectUri(request));
  url.searchParams.set('access_type', 'offline');
  // Always ask, so Zoho returns a refresh token even if the app was approved before.
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: STATE_PATH,
    maxAge: 600,
  });
  return res;
}
