'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FaCheckCircle, FaCopy, FaExclamationTriangle, FaExternalLinkAlt, FaGithub, FaSpinner, FaTimes,
} from 'react-icons/fa';

interface RepoInfo {
  access: 'token' | 'sign-in' | 'none';
  repo: string;
  url: string;
  private: boolean;
  canPush: boolean;
  branches: string[];
  branch: string;
  branchChosen: boolean;
  branchMissing: boolean;
  error: string;
}

interface Status {
  available: boolean;
  signedIn: boolean;
  login: string;
  scopes: string[];
  pending: { code: string; url: string; startedAt: number; expiresAt: number } | null;
  error: string;
  info?: RepoInfo;
}

type Change = 'sign-in' | 'branch' | 'token';

const API = '/api/admin/integrations/github-login';

/**
 * The GitHub card's connection panel.
 *
 * "Sign in with GitHub": the server starts a web sign-in, shows the one-time
 * code, and this panel waits until it is approved on GitHub. Below it, the
 * repository and its branches are read from GitHub: the repository is the one
 * the server's code was checked out from, and the branch is picked from the
 * list GitHub returns. Neither is typed in.
 */
export default function GitHubWebLogin({
  onChange,
  refreshKey = 0,
}: {
  /** Called after a sign-in ends, a branch is chosen or the token is removed. */
  onChange?: (signedIn: boolean, what: Change) => void;
  /** Change it to make the panel read GitHub again (after a token is saved). */
  refreshKey?: number;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const wasPending = useRef(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  /** Take in a server answer. Returns true when a sign-in has just ended. */
  const apply = useCallback((s: Status, what: Change | null = null) => {
    setStatus(s);
    if (s.info) setInfo(s.info);
    const ended = wasPending.current && !s.pending;
    wasPending.current = !!s.pending;
    if (ended) onChangeRef.current?.(s.signedIn, 'sign-in');
    else if (what) onChangeRef.current?.(s.signedIn, what);
    return ended;
  }, []);

  const read = useCallback(async (withInfo: boolean): Promise<boolean> => {
    try {
      const res = await fetch(withInfo ? `${API}?info=1` : API, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return apply(await res.json());
    } catch (e: any) {
      setError(e?.message || 'Could not read the GitHub connection');
      return false;
    }
  }, [apply]);

  useEffect(() => { read(true); }, [read, refreshKey]);

  // While a code waits for approval, ask the server every 3 s. When the
  // sign-in ends, read the repository again: it may be reachable now.
  const pending = status?.pending || null;
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(async () => { if (await read(false)) read(true); }, 3000);
    return () => clearInterval(t);
  }, [pending, read]);

  const post = async (body: Record<string, string>, what: Change | null, done = '') => {
    setBusy(body.action); setError(''); setNote(''); setCopied(false);
    try {
      const res = await fetch(API, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      apply(data, what);
      setNote(done);
    } catch (e: any) {
      setError(e?.message || 'Request failed');
    } finally {
      setBusy('');
    }
  };

  const copy = async () => {
    if (!pending) return;
    try { await navigator.clipboard.writeText(pending.code); setCopied(true); } catch { /* shown on screen anyway */ }
  };

  if (!status) {
    return (
      <div className="mt-3 text-xs text-text-muted flex items-center gap-2">
        {error ? error : <><FaSpinner className="animate-spin" aria-hidden="true" /> Reading the GitHub connection…</>}
      </div>
    );
  }

  const failure = error || status.error;
  const connected = !!info && info.access !== 'none';
  const confirmed = connected && !info!.error;

  return (
    <div className="mt-3 rounded border border-dark-border bg-dark-lighter px-3 py-3">
      {status.available ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex-1 min-w-[13rem] text-sm">
            <p className="text-text-primary">
              {status.signedIn ? (
                <>
                  <FaCheckCircle className="inline -mt-0.5 mr-1.5 text-green-400" aria-hidden="true" />
                  This server is signed in to GitHub as <strong>{status.login}</strong>.
                </>
              ) : (
                <>
                  <FaGithub className="inline -mt-0.5 mr-1.5 text-text-secondary" aria-hidden="true" />
                  This server is not signed in to GitHub.
                </>
              )}
            </p>
            <p className="text-xs text-text-muted mt-0.5">
              The sign-in can reach every repository that account can. For access to this repository only, use a token below.
            </p>
          </div>
          {!pending && (
            <button type="button" onClick={() => post({ action: 'start' }, null)} disabled={!!busy} className="btn-secondary px-3 py-1.5 shrink-0">
              {busy === 'start' ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaGithub aria-hidden="true" />}
              {status.signedIn ? 'Sign in again' : 'Sign in with GitHub'}
            </button>
          )}
        </div>
      ) : (
        <p className="text-xs text-text-secondary">
          <FaExclamationTriangle className="inline -mt-0.5 mr-1.5 text-yellow-400" aria-hidden="true" />
          Web sign-in needs the GitHub CLI (<code>gh</code>) on this server, and it isn&apos;t installed. Use an access token below instead.
        </p>
      )}

      {pending && (
        <div className="mt-3 rounded border border-cyan-500/30 bg-cyan-500/10 px-3 py-3" role="status" aria-live="polite">
          <p className="text-sm text-text-primary">1. Copy this one-time code:</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <code dir="ltr" className="px-3 py-1.5 rounded bg-dark-card border border-dark-border text-xl tracking-widest text-text-primary select-all">
              {pending.code}
            </code>
            <button type="button" onClick={copy} className="btn-secondary px-3 py-1.5">
              <FaCopy aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-sm text-text-primary mt-3">2. Enter it on GitHub and approve:</p>
          <a href={pending.url} target="_blank" rel="noopener noreferrer" className="btn-primary px-3 py-1.5 mt-1.5 inline-flex">
            <FaExternalLinkAlt aria-hidden="true" /> Open github.com/login/device
          </a>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
            <span className="inline-flex items-center gap-2">
              <FaSpinner className="animate-spin" aria-hidden="true" /> Waiting for your approval. The code expires at{' '}
              {new Date(pending.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
            </span>
            <button type="button" onClick={() => post({ action: 'cancel' }, null)} disabled={!!busy} className="inline-flex items-center gap-1 text-text-muted hover:text-text-primary">
              <FaTimes aria-hidden="true" /> Cancel
            </button>
          </div>
        </div>
      )}

      {failure && !pending && <p className="mt-2 text-xs text-red-300">{failure}</p>}

      {/* Repository and branch: read from GitHub, never typed. */}
      <dl className="mt-3 pt-3 border-t border-dark-border grid gap-x-4 gap-y-1 sm:gap-y-3 sm:grid-cols-[7rem_1fr] text-sm">
        <dt className="text-xs font-medium text-text-secondary sm:pt-0.5">Repository</dt>
        <dd className="min-w-0 mb-2 sm:mb-0">
          {!info ? (
            <span className="text-xs text-text-muted">Reading…</span>
          ) : info.repo ? (
            <>
              {info.url ? (
                <a href={info.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="text-text-primary hover:text-cyber-cyan break-all">
                  {info.repo} <FaExternalLinkAlt className="inline -mt-0.5 ml-0.5 text-[10px] text-text-muted" aria-hidden="true" />
                </a>
              ) : (
                <span dir="ltr" className="text-text-primary break-all">{info.repo}</span>
              )}
              {confirmed && (
                <span className="ml-2 text-xs text-text-muted whitespace-nowrap">
                  {info.private ? 'private' : 'public'} ·{' '}
                  {info.canPush ? 'can push' : <span className="text-yellow-400">read-only</span>}
                </span>
              )}
              <p className="text-xs text-text-muted mt-0.5">
                The repository this server&apos;s code was checked out from{confirmed ? ', confirmed on GitHub.' : '.'}
              </p>
            </>
          ) : (
            <span className="text-xs text-text-muted">The code on this server is not a GitHub checkout.</span>
          )}
        </dd>

        <dt className="text-xs font-medium text-text-secondary sm:pt-1.5">
          <label htmlFor="github-branch">Branch</label>
        </dt>
        <dd className="min-w-0">
          {!info ? (
            <span className="text-xs text-text-muted">Reading…</span>
          ) : !connected ? (
            <span className="text-xs text-text-muted">Sign in with GitHub to read the branches.</span>
          ) : info.error || info.branches.length === 0 ? (
            <>
              <span dir="ltr" className="text-text-primary">{info.branch}</span>
              <p className="text-xs text-red-300 mt-0.5">
                The branches could not be read from GitHub{info.error ? `: ${info.error}` : '.'}
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="github-branch"
                  value={info.branchMissing ? '' : info.branch}
                  disabled={!!busy}
                  onChange={(e) => {
                    const b = e.target.value;
                    if (b) post({ action: 'set-branch', branch: b }, 'branch', `Now following ${b}.`);
                  }}
                  className="max-w-full px-2.5 py-1.5 text-sm bg-dark-card border border-dark-border rounded-md text-text-primary focus:border-cyber-cyan focus:outline-none"
                >
                  {info.branchMissing && <option value="">Choose a branch…</option>}
                  {info.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
                {busy === 'set-branch' && <FaSpinner className="animate-spin text-text-muted" aria-hidden="true" />}
                {note && !busy && (
                  <span className="text-xs text-green-400" role="status">
                    <FaCheckCircle className="inline -mt-0.5 mr-1" aria-hidden="true" />{note}
                  </span>
                )}
              </div>
              {info.branchMissing ? (
                <p className="text-xs text-red-300 mt-1">
                  <FaExclamationTriangle className="inline -mt-0.5 mr-1" aria-hidden="true" />
                  GitHub has no branch named <span dir="ltr">&ldquo;{info.branch}&rdquo;</span> in this repository. Choose one from the list.
                </p>
              ) : (
                <p className="text-xs text-text-muted mt-1">
                  The branch the live site follows. The list comes from GitHub ({info.branches.length}{info.branches.length >= 300 ? '+' : ''}).
                </p>
              )}
            </>
          )}
        </dd>

        {info?.access === 'token' && (
          <>
            <dt className="text-xs font-medium text-text-secondary mt-2 sm:mt-0 sm:pt-0.5">Access</dt>
            <dd className="min-w-0 text-xs text-text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>A saved access token is used instead of the sign-in.</span>
              <button
                type="button"
                onClick={() => post({ action: 'remove-token' }, 'token')}
                disabled={!!busy}
                className="inline-flex items-center gap-1 text-red-300 hover:text-red-200"
              >
                <FaTimes aria-hidden="true" /> Remove the token
              </button>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
