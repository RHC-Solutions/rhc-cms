'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { FaCheckCircle, FaCopy, FaExternalLinkAlt, FaGithub, FaSpinner, FaTimes } from 'react-icons/fa';

interface Status {
  available: boolean;
  signedIn: boolean;
  login: string;
  scopes: string[];
  pending: { code: string; url: string; startedAt: number; expiresAt: number } | null;
  error: string;
}

const API = '/api/admin/integrations/github-login';

/**
 * "Sign in with GitHub" for the GitHub card: the server starts a web sign-in,
 * shows the one-time code, and this panel waits until it is approved on GitHub.
 */
export default function GitHubWebLogin({ onChange }: { onChange?: (signedIn: boolean) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const wasPending = useRef(false);

  const apply = useCallback((s: Status) => {
    setStatus(s);
    if (wasPending.current && !s.pending) onChange?.(s.signedIn);
    wasPending.current = !!s.pending;
  }, [onChange]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      apply(await res.json());
    } catch (e: any) {
      setError(e?.message || 'Could not read the sign-in status');
    }
  }, [apply]);

  useEffect(() => { load(); }, [load]);

  // While a code waits for approval, ask the server every 3 s.
  const pending = status?.pending || null;
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [pending, load]);

  const act = async (action: 'start' | 'cancel') => {
    setBusy(true); setError(''); setCopied(false);
    try {
      const res = await fetch(API, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      apply(data);
    } catch (e: any) {
      setError(e?.message || 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!pending) return;
    try { await navigator.clipboard.writeText(pending.code); setCopied(true); } catch { /* shown on screen anyway */ }
  };

  if (!status) {
    return (
      <div className="mt-3 text-xs text-text-muted flex items-center gap-2">
        {error ? error : <><FaSpinner className="animate-spin" aria-hidden="true" /> Checking the GitHub sign-in…</>}
      </div>
    );
  }

  if (!status.available) {
    return (
      <div className="mt-3 rounded border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-text-secondary">
        Web sign-in needs the GitHub CLI (<code>gh</code>) on this server, and it isn&apos;t installed. Use an access token below instead.
      </div>
    );
  }

  const failure = error || status.error;

  return (
    <div className="mt-3 rounded border border-dark-border bg-dark-lighter px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <FaGithub className="text-lg text-text-secondary shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-[14rem] text-sm">
          {status.signedIn ? (
            <span className="text-text-primary inline-flex items-center gap-1.5">
              <FaCheckCircle className="text-green-400" aria-hidden="true" />
              This server is signed in to GitHub as <strong>{status.login}</strong>.
            </span>
          ) : (
            <span className="text-text-primary">This server is not signed in to GitHub.</span>
          )}
          <p className="text-xs text-text-muted mt-0.5">
            The sign-in can reach every repository that account can. For access to this repository only, use a token below.
          </p>
        </div>
        {!pending && (
          <button type="button" onClick={() => act('start')} disabled={busy} className="btn-secondary px-3 py-1.5 shrink-0">
            {busy ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaGithub aria-hidden="true" />}
            {status.signedIn ? 'Sign in again' : 'Sign in with GitHub'}
          </button>
        )}
      </div>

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
            <button type="button" onClick={() => act('cancel')} disabled={busy} className="inline-flex items-center gap-1 text-text-muted hover:text-text-primary">
              <FaTimes aria-hidden="true" /> Cancel
            </button>
          </div>
        </div>
      )}

      {failure && !pending && (
        <p className="mt-2 text-xs text-red-300">{failure}</p>
      )}
    </div>
  );
}
