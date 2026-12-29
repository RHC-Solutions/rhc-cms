'use client';

import { useCallback, useEffect, useState } from 'react';
import { FaCheckCircle, FaCopy, FaExclamationTriangle, FaSpinner } from 'react-icons/fa';

interface Status {
  configured: boolean;
  connected: boolean;
  dataCenter: string;
  redirectUri: string;
}

/**
 * Connect with Zoho, in the Zoho CRM card. The button is a plain link: the
 * server sends the browser to Zoho's consent screen and Zoho sends it back
 * here (?zoho=connected or ?zoho=error:<message>). No token reaches the page.
 */
export default function ZohoConnect({
  refreshKey,
  onChange,
}: {
  refreshKey: number;
  onChange: (connected: boolean, message?: { type: 'success' | 'error'; text: string }) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/integrations/zoho-login', { credentials: 'include', cache: 'no-store' });
      if (r.ok) setStatus(await r.json());
    } catch {
      /* the card still works for saving the client */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // The result of a sign-in that just came back from Zoho.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('zoho');
    if (!result) return;
    url.searchParams.delete('zoho');
    window.history.replaceState(null, '', url.toString());
    if (result === 'connected') onChange(true, { type: 'success', text: 'Connected to Zoho CRM.' });
    else onChange(false, { type: 'error', text: result.replace(/^error:/, '') || 'The Zoho sign-in failed.' });
    // Run once, on the first render after the redirect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const disconnect = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/admin/integrations/zoho-login', { method: 'DELETE', credentials: 'include' });
      if (r.ok) {
        setStatus(await r.json());
        onChange(false, { type: 'success', text: 'Disconnected from Zoho CRM.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!status) return;
    try {
      await navigator.clipboard.writeText(status.redirectUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the address is shown and can be selected by hand */
    }
  };

  if (!status) {
    return (
      <div className="mt-3 text-xs text-text-muted flex items-center gap-2">
        <FaSpinner className="animate-spin" aria-hidden="true" /> Reading the Zoho connection…
      </div>
    );
  }

  return (
    <div className="mt-3 rounded border border-dark-border bg-dark-lighter px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {status.connected ? (
          <p className="flex-1 min-w-[12rem] text-sm text-green-300 flex items-center gap-2">
            <FaCheckCircle aria-hidden="true" /> Connected. New website leads go to Zoho CRM.
          </p>
        ) : (
          <p className="flex-1 min-w-[12rem] text-sm text-text-secondary flex items-center gap-2">
            <FaExclamationTriangle className="text-yellow-300" aria-hidden="true" />
            {status.configured ? 'Not connected yet.' : 'Save the client ID and client secret, then connect.'}
          </p>
        )}
        {status.connected && status.configured && (
          <a
            href="/api/admin/integrations/zoho-login/start"
            title="Sign in to Zoho again, for example to grant new permissions"
            className="btn-secondary px-3 py-1.5 shrink-0 inline-flex"
          >
            Reconnect
          </a>
        )}
        {status.connected ? (
          <button type="button" onClick={disconnect} disabled={busy} className="btn-secondary px-3 py-1.5 shrink-0">
            {busy ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : status.configured ? (
          <a href="/api/admin/integrations/zoho-login/start" className="btn-primary px-3 py-1.5 shrink-0 inline-flex">
            Connect with Zoho
          </a>
        ) : null}
      </div>
      <div className="mt-3 pt-3 border-t border-dark-border text-xs text-text-muted">
        <p>Authorized Redirect URI to paste into the Zoho API console:</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <code className="min-w-0 break-all rounded bg-dark px-2 py-1 text-text-primary">{status.redirectUri}</code>
          <button type="button" onClick={copy} className="btn-secondary px-2 py-1 inline-flex items-center gap-1.5">
            <FaCopy aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
    </div>
  );
}
