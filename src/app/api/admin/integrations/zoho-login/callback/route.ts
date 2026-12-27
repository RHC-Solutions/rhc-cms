import { timingSafeEqual } from 'node:crypto';
import { NextRequest } from 'next/server';
import { finishZohoSignIn } from '@adminpanel/lib/zoho-crm';
import { STATE_COOKIE, backToCard, forbidden, redirectUri } from '../shared';

/**
 * Where Zoho sends the admin back after the consent screen. Checks the state
 * value, swaps the code for tokens and stores the refresh token, then returns
 * to the Zoho card. Admin only: the admin's own browser makes this request.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const same = (a: string, b: string) =>
  a.length > 0 && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  if (q.get('error')) return backToCard(request, `error:Zoho said: ${q.get('error')}`);
  const state = q.get('state') || '';
  const expected = request.cookies.get(STATE_COOKIE)?.value || '';
  if (!same(state, expected)) {
    return backToCard(request, 'error:The sign-in expired or did not start here. Press Connect with Zoho again.');
  }
  const code = q.get('code');
  if (!code) return backToCard(request, 'error:Zoho returned no code.');
  try {
    await finishZohoSignIn(code, redirectUri(request), q.get('accounts-server') || undefined);
    return backToCard(request, 'connected');
  } catch (e: any) {
    return backToCard(request, `error:${e?.message || 'Sign-in failed'}`);
  }
}
