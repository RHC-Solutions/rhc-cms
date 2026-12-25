/**
 * GitHub web sign-in for the server, through the GitHub CLI (`gh`).
 *
 * The GitHub card in Integrations offers "Sign in with GitHub": the server runs
 * `gh auth login --web`, which prints a one-time code; the admin enters it at
 * github.com/login/device and approves. `gh` then keeps the login in its own
 * store and git uses it for github.com (`gh auth git-credential`), so Updates &
 * rollbacks can fetch and push without a pasted token.
 *
 * The token never passes through this code: it is not read, returned or logged.
 * Only the account name and the scope names are reported. Server-only.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { deleteSecret, getSecret, setSecrets } from './env';

const HOST = 'github.com';
/** GitHub's device codes live 15 minutes. */
const LOGIN_TTL_MS = 15 * 60 * 1000;
const STATUS_TTL_MS = 30 * 1000;

export interface GitHubLoginStatus {
  /** `gh` is installed on the server. */
  available: boolean;
  signedIn: boolean;
  login: string;
  scopes: string[];
  /** A sign-in waiting for approval on GitHub. */
  pending: { code: string; url: string; startedAt: number; expiresAt: number } | null;
  /** Why the last sign-in ended without a login, if it did. */
  error: string;
}

interface Store {
  child: ChildProcess | null;
  code: string;
  url: string;
  startedAt: number;
  error: string;
  available: boolean | null;
  cache: { at: number; signedIn: boolean; login: string; scopes: string[] } | null;
}

// Route bundles do not share module state, so the running sign-in lives on globalThis.
const G = globalThis as unknown as { __adminGithubLogin?: Store };
const store = (): Store =>
  (G.__adminGithubLogin ||= { child: null, code: '', url: '', startedAt: 0, error: '', available: null, cache: null });

/** Environment for `gh`: no token variables (they override the stored login) and no prompts. */
export function ghEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', BROWSER: 'true' };
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_HOST']) delete env[k];
  return env;
}

function gh(args: string[], timeout = 15_000): Promise<{ code: number; out: string; stdout: string }> {
  return new Promise((resolve) => {
    execFile('gh', args, { env: ghEnv(), timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as any).code === 'number' ? (err as any).code : 1) : 0;
      resolve({ code, out: `${stdout || ''}${stderr || ''}`, stdout: String(stdout || '') });
    });
  });
}

export async function ghAvailable(): Promise<boolean> {
  const s = store();
  if (s.available === null) s.available = (await gh(['--version'], 5000)).code === 0;
  return s.available;
}

/** `gh api <path>` as parsed JSON, with the server's sign-in. Throws GitHub's message on failure. */
export async function ghApi<T = any>(path: string): Promise<T> {
  const { code, out, stdout } = await gh(['api', '-H', 'X-GitHub-Api-Version: 2022-11-28', path]);
  let json: any = null;
  try { json = JSON.parse(stdout); } catch { /* not JSON */ }
  if (code !== 0) {
    const last = (out.trim().split('\n').pop() || '').replace(/^gh:\s*/, '');
    throw new Error(json?.message || last || 'GitHub request failed');
  }
  return json as T;
}

/** owner/name of the first github.com remote of the server checkout, or ''. */
export function checkoutRepo(): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', ['remote', '-v'], { cwd: process.cwd(), timeout: 5000 }, (_err, stdout) => {
      const m = String(stdout || '').match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\s/);
      resolve(m ? m[1] : '');
    });
  });
}

async function signedInAs(force = false): Promise<{ signedIn: boolean; login: string; scopes: string[] }> {
  const s = store();
  if (!force && s.cache && Date.now() - s.cache.at < STATUS_TTL_MS) return s.cache;
  const { code, out } = await gh(['auth', 'status', '--hostname', HOST]);
  const login = (out.match(/account\s+(\S+)/) || out.match(/Logged in to \S+ as\s+(\S+)/) || [])[1] || '';
  const scopes = ((out.match(/Token scopes:\s*(.+)/) || [])[1] || '')
    .split(',').map((x) => x.replace(/['"\s]/g, '')).filter(Boolean).sort();
  s.cache = { at: Date.now(), signedIn: code === 0 && !!login, login: code === 0 ? login : '', scopes: code === 0 ? scopes : [] };
  return s.cache;
}

const alive = (s: Store) => !!s.child && s.child.exitCode === null && !s.child.killed;

export async function getGitHubLoginStatus(force = false): Promise<GitHubLoginStatus> {
  const s = store();
  if (!(await ghAvailable())) return { available: false, signedIn: false, login: '', scopes: [], pending: null, error: '' };
  const who = await signedInAs(force);
  const pending = alive(s) && s.code
    ? { code: s.code, url: s.url, startedAt: s.startedAt, expiresAt: s.startedAt + LOGIN_TTL_MS }
    : null;
  return { available: true, signedIn: who.signedIn, login: who.login, scopes: who.scopes, pending, error: s.error };
}

/**
 * Start a web sign-in and return once `gh` has printed the one-time code (or
 * failed). `gh` keeps running until the code is approved, refused or expired.
 */
export async function startGitHubLogin(): Promise<GitHubLoginStatus> {
  const s = store();
  if (!(await ghAvailable())) return getGitHubLoginStatus();
  if (alive(s) && s.code) return getGitHubLoginStatus();
  if (alive(s)) s.child?.kill();

  s.code = ''; s.url = ''; s.error = ''; s.startedAt = Date.now();
  const child = spawn('gh', ['auth', 'login', '--hostname', HOST, '--git-protocol', 'https', '--web'], {
    env: ghEnv(), stdio: ['ignore', 'pipe', 'pipe'],
  });
  s.child = child;

  let log = '';
  const expiry = setTimeout(() => { if (child.exitCode === null) child.kill(); }, LOGIN_TTL_MS);
  expiry.unref?.();

  await new Promise<void>((resolve) => {
    const giveUp = setTimeout(resolve, 20_000);
    const onData = (buf: Buffer) => {
      log += buf.toString();
      const code = log.match(/one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i);
      if (code && !s.code) {
        s.code = code[1];
        s.url = (log.match(/https:\/\/github\.com\/login\/device\S*/) || [])[0] || `https://${HOST}/login/device`;
        clearTimeout(giveUp);
        resolve();
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (e) => { s.error = `Could not start the GitHub CLI: ${e.message}`; clearTimeout(giveUp); resolve(); });
    child.on('exit', (code, signal) => {
      clearTimeout(expiry);
      if (s.child === child) {
        s.child = null;
        s.cache = null;
        // Point git at the new sign-in (a no-op where it already is).
        if (code === 0) void gh(['auth', 'setup-git', '--hostname', HOST]).catch(() => undefined);
        if (code !== 0) {
          // gh's last line says why (denied, expired, network). It never prints the token.
          const last = log.trim().split('\n').filter((l) => !/one-time code|login\/device|clipboard/i.test(l)).pop() || '';
          s.error = signal ? 'The sign-in was cancelled or the code expired.' : (last.replace(/^[!X✗\s]+/, '').slice(0, 300) || 'The sign-in did not complete.');
        }
      }
      clearTimeout(giveUp);
      resolve();
    });
  });

  if (!s.code && alive(s)) { child.kill(); s.error ||= 'GitHub did not return a sign-in code. Try again.'; }
  return getGitHubLoginStatus();
}

export async function cancelGitHubLogin(): Promise<GitHubLoginStatus> {
  const s = store();
  if (alive(s)) s.child?.kill();
  s.child = null; s.code = ''; s.url = ''; s.error = '';
  return getGitHubLoginStatus();
}

// ---------- repository and branch, read from GitHub ----------

/** Updates & rollbacks follow this branch until another one is chosen. */
export const DEFAULT_BRANCH = 'main';
/** A branch name we are willing to hand to git: no spaces, no '@', no leading dash. */
export const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

/** A GitHub API GET: with the access token when one is saved, otherwise with the web sign-in. */
export async function githubGet<T = any>(path: string): Promise<T> {
  const token = (getSecret('GITHUB_TOKEN') || '').trim();
  if (!token) return ghApi<T>(path);
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'rhc-admin' },
    signal: AbortSignal.timeout(15_000),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || `GitHub answered ${res.status}`);
  return data as T;
}

export interface GitHubRepoInfo {
  /** How GitHub is reached: a saved access token (used first), the web sign-in, or nothing yet. */
  access: 'token' | 'sign-in' | 'none';
  /** owner/name of the server checkout's GitHub remote; '' when the code is not a GitHub checkout. */
  repo: string;
  url: string;
  private: boolean;
  canPush: boolean;
  /** Branch names on GitHub (the first 300). */
  branches: string[];
  /** The branch the site follows: the chosen one, else the default. */
  branch: string;
  /** A branch was chosen here (otherwise `branch` is the default). */
  branchChosen: boolean;
  /** GitHub has no branch of that name. */
  branchMissing: boolean;
  /** Why the repository could not be read, if it could not. */
  error: string;
}

/** The repository of the server's code checkout and its branches, as GitHub reports them. */
export async function getGitHubRepoInfo(): Promise<GitHubRepoInfo> {
  const token = (getSecret('GITHUB_TOKEN') || '').trim();
  const chosen = (getSecret('GITHUB_BRANCH') || '').trim();
  const info: GitHubRepoInfo = {
    access: token ? 'token' : 'none',
    repo: await checkoutRepo(),
    url: '', private: false, canPush: false, branches: [],
    branch: chosen || DEFAULT_BRANCH, branchChosen: !!chosen, branchMissing: false, error: '',
  };
  if (!token) {
    const who = (await ghAvailable()) ? await signedInAs() : { signedIn: false };
    if (!who.signedIn) return info;
    info.access = 'sign-in';
  }
  if (!info.repo) {
    info.error = 'The code on this server is not a GitHub checkout, so there is no repository to follow.';
    return info;
  }
  try {
    const r = await githubGet<any>(`repos/${info.repo}`);
    info.repo = String(r.full_name || info.repo);
    info.url = String(r.html_url || `https://github.com/${info.repo}`);
    info.private = !!r.private;
    info.canPush = !!r.permissions?.push;
    for (let page = 1; page <= 3; page++) {
      const list = await githubGet<any[]>(`repos/${info.repo}/branches?per_page=100&page=${page}`);
      if (!Array.isArray(list)) break;
      info.branches.push(...list.map((b) => String(b?.name || '')).filter(Boolean));
      if (list.length < 100) break;
    }
    info.branchMissing = !info.branches.includes(info.branch);
  } catch (e: any) {
    info.error = e?.message || 'GitHub could not be reached';
  }
  return info;
}

/** Follow another branch. It must exist on GitHub; nothing is saved otherwise. */
export async function setGitHubBranch(branch: string): Promise<{ ok: boolean; error: string }> {
  const name = String(branch || '').trim();
  if (!BRANCH_RE.test(name) || name.includes('..')) return { ok: false, error: 'That is not a branch name.' };
  const repo = await checkoutRepo();
  if (!repo) return { ok: false, error: 'The code on this server is not a GitHub checkout.' };
  try {
    await githubGet(`repos/${repo}/branches/${name.split('/').map(encodeURIComponent).join('/')}`);
  } catch (e: any) {
    const why = String(e?.message || '');
    return {
      ok: false,
      error: /not found/i.test(why)
        ? `GitHub has no branch "${name}" in ${repo}.`
        : `The branch could not be checked on GitHub: ${why || 'no answer'}`,
    };
  }
  setSecrets({ GITHUB_BRANCH: name });
  return { ok: true, error: '' };
}

/** Drop the saved access token, so GitHub is reached through the web sign-in again. */
export function removeGitHubToken(): void {
  deleteSecret('GITHUB_TOKEN');
}
