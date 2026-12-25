import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { cancelGitHubLogin, getGitHubLoginStatus, startGitHubLogin } from '@adminpanel/lib/github-login';

/**
 * Web sign-in to GitHub for the server (the GitHub card in Integrations).
 * GET: who the server is signed in as, and a sign-in waiting for approval.
 * POST {action: 'start' | 'cancel'}: start a sign-in (returns the one-time code) or drop it.
 * Admin only. The token itself never leaves the GitHub CLI's store.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const forbidden = async (request: NextRequest) => {
  const token = await getToken({ req: request as any, secret: process.env.NEXTAUTH_SECRET });
  return (token as any)?.role === 'admin'
    ? null
    : NextResponse.json({ error: 'Unauthorized: admin role required' }, { status: 403 });
};

const send = (body: unknown) => NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  return send(await getGitHubLoginStatus());
}

export async function POST(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  let body: any = {};
  try { body = await request.json(); } catch { /* no body: handled below */ }
  if (body?.action === 'start') return send(await startGitHubLogin());
  if (body?.action === 'cancel') return send(await cancelGitHubLogin());
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
