import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { getSecret } from '@adminpanel/lib/env';

export const STATE_COOKIE = 'zoho_oauth_state';
/** The state cookie is sent only to the sign-in routes. */
export const STATE_PATH = '/api/admin/integrations/zoho-login';
export const CALLBACK_PATH = `${STATE_PATH}/callback`;

export const forbidden = async (request: NextRequest) => {
  const token = await getToken({ req: request as any, secret: process.env.NEXTAUTH_SECRET });
  return (token as any)?.role === 'admin'
    ? null
    : NextResponse.json({ error: 'Unauthorized: admin role required' }, { status: 403 });
};

/**
 * The address Zoho sends the admin back to. It must match the redirect URI
 * registered in the Zoho API console exactly, so it comes from the site's own
 * address setting (NEXTAUTH_URL), not from request headers a proxy may rewrite.
 */
export function redirectUri(request: NextRequest): string {
  const base = (getSecret('NEXTAUTH_URL') || process.env.NEXTAUTH_URL || request.nextUrl.origin).replace(/\/+$/, '');
  return `${base}${CALLBACK_PATH}`;
}

/** Back to the Zoho card, with a short result the card shows. */
export function backToCard(request: NextRequest, result: string): NextResponse {
  const base = redirectUri(request).slice(0, -CALLBACK_PATH.length);
  const url = new URL('/admin/settings', base);
  url.searchParams.set('tab', 'integrations');
  url.searchParams.set('open', 'zoho-crm');
  url.searchParams.set('zoho', result.slice(0, 200));
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, '', { path: STATE_PATH, maxAge: 0 });
  return res;
}
