import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import {
  cancelGitHubLogin, getGitHubLoginStatus, getGitHubRepoInfo, removeGitHubToken, setGitHubBranch, startGitHubLogin,
} from '@adminpanel/lib/github-login';

/**
 * Web sign-in to GitHub for the server (the GitHub card in Integrations).
 * GET: who the server is signed in as, and a sign-in waiting for approval.
 *   With ?info=1 also `info`: the repository of the server's code and its
 *   branches, read from GitHub. Nothing about them is typed in.
 * POST {action}:
 *   'start' | 'cancel'   start a sign-in (returns the one-time code) or drop it
 *   'set-branch'         follow {branch}; it must exist on GitHub
 *   'remove-token'       drop the saved access token
 * Admin only. No token is ever returned: not the sign-in's, not the saved one.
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
  const status = await getGitHubLoginStatus();
  if (request.nextUrl.searchParams.get('info') !== '1') return send(status);
  return send({ ...status, info: await getGitHubRepoInfo() });
}

const full = async (extra: Record<string, unknown> = {}) =>
  send({ ...(await getGitHubLoginStatus()), info: await getGitHubRepoInfo(), ...extra });

export async function POST(request: NextRequest) {
  const denied = await forbidden(request);
  if (denied) return denied;
  let body: any = {};
  try { body = await request.json(); } catch { /* no body: handled below */ }
  if (body?.action === 'start') return send(await startGitHubLogin());
  if (body?.action === 'cancel') return send(await cancelGitHubLogin());
  if (body?.action === 'set-branch') {
    const r = await setGitHubBranch(String(body?.branch || ''));
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return full({ saved: true });
  }
  if (body?.action === 'remove-token') {
    removeGitHubToken();
    return full({ saved: true });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
