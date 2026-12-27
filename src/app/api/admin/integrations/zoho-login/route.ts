import { NextRequest, NextResponse } from 'next/server';
import { disconnectZoho, getZohoStatus } from '@adminpanel/lib/zoho-crm';
import { forbidden, redirectUri } from './shared';

/**
 * Zoho CRM sign-in status for the Integrations card.
 * GET: whether the client is saved and connected, and the redirect URI to
 *   register in the Zoho API console.
 * DELETE: disconnect (the refresh token is removed and revoked at Zoho).
 * Admin only. No token is ever returned.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const send = (body: unknown) => NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  return send({ ...getZohoStatus(), redirectUri: redirectUri(request) });
}

export async function DELETE(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  await disconnectZoho();
  return send({ ...getZohoStatus(), redirectUri: redirectUri(request) });
}
