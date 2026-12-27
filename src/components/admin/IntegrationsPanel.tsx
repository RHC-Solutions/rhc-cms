'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  FaCheckCircle,
  FaTimesCircle,
  FaEye,
  FaEyeSlash,
  FaSave,
  FaLink,
  FaChevronDown,
  FaChevronRight,
  FaSpinner,
  FaFlask,
  FaSearch,
} from 'react-icons/fa';
import { INTEGRATIONS, type Integration, type IntegrationField } from '@adminpanel/lib/integrations';
import { isSecretField, secretPreview } from '@adminpanel/lib/secret-preview';
import GitHubWebLogin from './GitHubWebLogin';
import ZohoConnect from './ZohoConnect';

type ValueMap = Record<string, string>;
type Message = { type: 'success' | 'error'; text: string };

interface TestCheck { name: string; ok: boolean; message: string; }
interface TestResult { ok: boolean; summary: string; checks: TestCheck[]; }

const INTEGRATIONS_WITHOUT_TESTS = new Set(['misc', 'cloudflare']);

/**
 * Saved secrets arrive from the server only as a preview (first and last 4
 * characters). Their inputs start empty; typing a value replaces the saved one.
 */
const SECRET_KEYS = new Set(INTEGRATIONS.flatMap((i) => i.fields.filter(isSecretField).map((f) => f.envVar)));
const draftsFrom = (values: ValueMap): ValueMap =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, SECRET_KEYS.has(k) ? '' : v]));

type CardStatus = { tone: 'ok' | 'part' | 'none'; label: string };
const STATUS_TONE: Record<CardStatus['tone'], string> = {
  ok: 'bg-green-500/15 text-green-300',
  part: 'bg-yellow-500/15 text-yellow-300',
  none: 'bg-dark-lighter text-text-muted',
};

/** What a card's fields say about it. Optional fields don't hold a card back. */
function cardStatus(integration: Integration, values: ValueMap): CardStatus {
  const has = (f: IntegrationField) => (values[f.envVar] ?? '').trim() !== '';
  const required = integration.fields.filter((f) => !f.optional);
  const counted = required.length ? required : integration.fields;
  const filled = counted.filter(has).length;
  if (counted.length > 0 && filled === counted.length) return { tone: 'ok', label: 'Filled in' };
  if (!integration.fields.some(has)) return { tone: 'none', label: 'Not set up' };
  return { tone: 'part', label: `${filled} of ${counted.length} filled in` };
}

/** The server's JSON answer, or null when it sent something else (a proxy's error page, say). */
async function readJson(res: Response): Promise<any> {
  try {
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

/**
 * `open` is an integration id (or one of its setting names): that card starts
 * open and scrolled into view, so search results and links can point at one card.
 */
export default function IntegrationsPanel({ open = '' }: { open?: string } = {}) {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [values, setValues] = useState<ValueMap>({});
  const [drafts, setDrafts] = useState<ValueMap>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, Message | null>>({});
  const [testing, setTesting] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, TestResult | null>>({});
  // The GitHub card also works through the server's web sign-in, with no field filled.
  const [githubLogin, setGithubLogin] = useState('');
  // Bumped after the GitHub card is saved, so its panel reads GitHub again.
  const [githubRefresh, setGithubRefresh] = useState(0);
  // The Zoho CRM card is connected by its sign-in (a refresh token no field shows).
  const [zohoConnected, setZohoConnected] = useState(false);
  const [zohoRefresh, setZohoRefresh] = useState(0);

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/integrations/config', { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setValues(data.values || {});
      setDrafts(draftsFrom(data.values || {}));
      setLoadFailed(false);
    } catch (err) {
      console.error('[Integrations] Failed to load config:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    fetch('/api/admin/integrations/github-login', { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setGithubLogin(d?.signedIn ? String(d.login || '') : ''))
      .catch(() => {});
    fetch('/api/admin/integrations/zoho-login', { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setZohoConnected(Boolean(d?.connected)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (loading || !open) return;
    const target = INTEGRATIONS.find((i) => i.id === open || i.fields.some((f) => f.envVar === open));
    if (!target) return;
    setExpanded((p) => ({ ...p, [target.id]: true }));
    const frame = requestAnimationFrame(() =>
      document.getElementById(`integration-${target.id}`)?.scrollIntoView({ block: 'start' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [loading, open]);

  // A field counts as changed when something was typed that differs from what is
  // stored. An emptied field is not a change: saved values are replaced, not removed.
  const isChanged = (integration: Integration) =>
    integration.fields.some((f) => {
      const draft = (drafts[f.envVar] ?? '').trim();
      return draft !== '' && draft !== (values[f.envVar] ?? '');
    });

  const toggleExpanded = (id: string) =>
    setExpanded((p) => ({ ...p, [id]: !p[id] }));

  const toggleReveal = (envVar: string) =>
    setRevealed((p) => ({ ...p, [envVar]: !p[envVar] }));

  const handleDraftChange = (envVar: string, val: string) =>
    setDrafts((p) => ({ ...p, [envVar]: val }));

  const handleSave = async (integration: Integration) => {
    setSaving((p) => ({ ...p, [integration.id]: true }));
    setMessages((p) => ({ ...p, [integration.id]: null }));

    // Only send fields whose draft differs from the loaded value AND isn't
    // empty. Empty fields are skipped (the server does the same) so we don't
    // accidentally clear an unrelated secret.
    const updates: ValueMap = {};
    for (const field of integration.fields) {
      const draftVal = (drafts[field.envVar] ?? '').trim();
      if (draftVal === '') continue;
      if (draftVal === (values[field.envVar] ?? '')) continue;
      updates[field.envVar] = draftVal;
    }

    if (Object.keys(updates).length === 0) {
      setMessages((p) => ({
        ...p,
        [integration.id]: { type: 'success', text: 'No changes to save.' },
      }));
      setSaving((p) => ({ ...p, [integration.id]: false }));
      return;
    }

    try {
      const res = await fetch('/api/admin/integrations/config', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: updates }),
      });
      const data = await readJson(res);
      if (res.ok && data?.success) {
        // Secrets are kept here only as their preview, and their inputs empty again.
        const shown = Object.fromEntries(
          Object.entries(updates).map(([k, v]) => [k, SECRET_KEYS.has(k) ? secretPreview(v) : v]),
        );
        setValues((p) => ({ ...p, ...shown }));
        setDrafts((p) => ({ ...p, ...draftsFrom(updates) }));
        setMessages((p) => ({
          ...p,
          [integration.id]: { type: 'success', text: data.message || 'Saved.' },
        }));
        if (integration.id === 'github') setGithubRefresh((n) => n + 1);
        if (integration.id === 'zoho-crm') setZohoRefresh((n) => n + 1);
      } else {
        setMessages((p) => ({
          ...p,
          [integration.id]: {
            type: 'error',
            text: data?.error
              ? `Not saved: ${data.error}`
              : `Not saved: the server answered ${res.status} without a reason. Nothing was changed.`,
          },
        }));
      }
    } catch (err: any) {
      setMessages((p) => ({
        ...p,
        [integration.id]: { type: 'error', text: 'Not saved: the request did not reach the server. Check the connection and try again.' },
      }));
    } finally {
      setSaving((p) => ({ ...p, [integration.id]: false }));
    }
  };

  const handleTest = async (integration: Integration) => {
    setTesting((p) => ({ ...p, [integration.id]: true }));
    setTestResults((p) => ({ ...p, [integration.id]: null }));
    try {
      const res = await fetch('/api/admin/integrations/test', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ integrationId: integration.id }),
      });
      const data = await readJson(res);
      const result: TestResult =
        data && typeof data.summary === 'string'
          ? { ok: !!data.ok, summary: data.summary, checks: Array.isArray(data.checks) ? data.checks : [] }
          : { ok: false, summary: data?.error || `The test did not run: the server answered ${res.status}.`, checks: [] };
      setTestResults((p) => ({ ...p, [integration.id]: result }));
    } catch {
      setTestResults((p) => ({
        ...p,
        [integration.id]: {
          ok: false,
          summary: 'The test did not run: the request did not reach the server.',
          checks: [],
        },
      }));
    } finally {
      setTesting((p) => ({ ...p, [integration.id]: false }));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-text-muted">
        <FaSpinner className="animate-spin mr-3" aria-hidden="true" /> Loading current values…
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const shown = q
    ? INTEGRATIONS.filter((i) =>
        [i.name, i.id, i.description, ...i.fields.flatMap((f) => [f.label, f.envVar])]
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    : INTEGRATIONS;

  return (
    <>
      <div className="mb-4">
        <h2 className="heading-md">Integrations</h2>
        <p className="text-text-secondary text-sm mt-1">
          Keys and sign-in details for the services this site works with. They are kept in the site database
          and take effect as soon as they are saved.
        </p>
      </div>

      {loadFailed && (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          The saved values could not be loaded, so every card looks empty. Reload the page before changing anything.
        </div>
      )}

      <div className="relative mb-3">
        <FaSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-text-muted" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a service or setting"
          aria-label="Find a service or setting"
          autoComplete="off"
          className="input min-h-[44px] !pl-9 sm:max-w-sm"
        />
      </div>

      {shown.length === 0 && (
        <p className="rounded-lg border border-dark-border bg-dark-card px-4 py-6 text-center text-sm text-text-muted">
          Nothing matches “{query.trim()}”.
        </p>
      )}

      <div className={`rounded-lg border border-dark-border bg-dark-card divide-y divide-dark-border overflow-hidden ${shown.length === 0 ? 'hidden' : ''}`}>
        {shown.map((integration) => {
          const isOpen = expanded[integration.id] ?? false;
          const status = cardStatus(integration, values);
          const changed = isChanged(integration);
          const msg = messages[integration.id];

          return (
            <div key={integration.id} id={`integration-${integration.id}`} className="scroll-mt-20">
              <button
                type="button"
                onClick={() => toggleExpanded(integration.id)}
                aria-expanded={isOpen}
                aria-controls={`integration-${integration.id}-body`}
                className={`w-full min-h-[48px] px-4 py-2.5 flex items-center gap-3 hover:bg-dark-lighter transition-colors text-left ${
                  isOpen ? 'bg-dark-lighter' : ''
                }`}
              >
                <span className="text-cyber-cyan text-xs shrink-0" aria-hidden="true">
                  {isOpen ? <FaChevronDown /> : <FaChevronRight />}
                </span>
                <span className="min-w-0 truncate sm:shrink-0 text-sm font-semibold text-text-primary">{integration.name}</span>
                {!isOpen && (
                  <span className="hidden sm:block flex-1 min-w-0 truncate text-xs text-text-muted">
                    {integration.description}
                  </span>
                )}
                {integration.id === 'github' ? (
                  // Connected through a token or the web sign-in; there is nothing else to fill in.
                  (values.GITHUB_TOKEN ?? '').trim() || githubLogin ? (
                    <span className={`ml-auto shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${STATUS_TONE.ok}`}>
                      {(values.GITHUB_TOKEN ?? '').trim() ? 'Token saved' : 'Signed in'}
                    </span>
                  ) : (
                    <span className={`ml-auto shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${STATUS_TONE.none}`}>
                      Not connected
                    </span>
                  )
                ) : integration.id === 'zoho-crm' && status.tone === 'ok' ? (
                  <span className={`ml-auto shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${zohoConnected ? STATUS_TONE.ok : STATUS_TONE.part}`}>
                    {zohoConnected ? 'Connected' : 'Not connected'}
                  </span>
                ) : (
                  <span className={`ml-auto shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${STATUS_TONE[status.tone]}`}>
                    {status.label}
                  </span>
                )}
              </button>

              {isOpen && (
                <div id={`integration-${integration.id}-body`} className="px-4 pt-3 pb-4 border-t border-dark-border">
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-text-muted">
                    <p className="flex-1 min-w-[16rem]">{integration.description}</p>
                    {integration.dashboardLink && (
                      <a
                        href={integration.dashboardLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-cyber-cyan hover:text-cyber-green shrink-0"
                      >
                        <FaLink aria-hidden="true" /> Open provider dashboard
                      </a>
                    )}
                  </div>

                  {integration.id === 'github' && (
                    <GitHubWebLogin
                      refreshKey={githubRefresh}
                      onChange={(signedIn, what) => {
                        // The old result no longer describes the connection.
                        setTestResults((p) => ({ ...p, [integration.id]: null }));
                        if (what === 'token') {
                          setValues((p) => ({ ...p, GITHUB_TOKEN: '' }));
                          setDrafts((p) => ({ ...p, GITHUB_TOKEN: '' }));
                          setMessages((p) => ({ ...p, [integration.id]: { type: 'success', text: 'The access token was removed.' } }));
                          return;
                        }
                        if (what !== 'sign-in' || !signedIn) return;
                        fetch('/api/admin/integrations/github-login', { credentials: 'include', cache: 'no-store' })
                          .then((r) => (r.ok ? r.json() : null))
                          .then((d) => setGithubLogin(d?.signedIn ? String(d.login || '') : ''))
                          .catch(() => {});
                        handleTest(integration);
                      }}
                    />
                  )}

                  {integration.id === 'zoho-crm' && (
                    <ZohoConnect
                      refreshKey={zohoRefresh}
                      onChange={(connected, message) => {
                        setZohoConnected(connected);
                        setTestResults((p) => ({ ...p, [integration.id]: null }));
                        if (message) setMessages((p) => ({ ...p, [integration.id]: message }));
                        if (connected) handleTest(integration);
                      }}
                    />
                  )}

                  <FieldGroup
                    fields={integration.fields}
                    drafts={drafts}
                    values={values}
                    revealed={revealed}
                    onChange={handleDraftChange}
                    onToggleReveal={toggleReveal}
                  />

                  {msg && (
                    <div
                      role={msg.type === 'error' ? 'alert' : 'status'}
                      className={`mt-3 flex items-start gap-2 rounded border px-3 py-2 text-sm ${
                        msg.type === 'success'
                          ? 'border-green-500/30 bg-green-500/10 text-green-300'
                          : 'border-red-500/30 bg-red-500/10 text-red-300'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">
                        {msg.type === 'success' ? <FaCheckCircle aria-hidden="true" /> : <FaTimesCircle aria-hidden="true" />}
                      </span>
                      <span className="min-w-0 break-words">{msg.text}</span>
                    </div>
                  )}

                  {testResults[integration.id] && (
                    <TestResultPanel result={testResults[integration.id]!} />
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                    {changed && (
                      <p className="basis-full text-sm text-yellow-300 sm:mr-auto sm:basis-auto">
                        Unsaved changes.
                        {!INTEGRATIONS_WITHOUT_TESTS.has(integration.id) && ' Save them before testing.'}
                      </p>
                    )}
                    {!INTEGRATIONS_WITHOUT_TESTS.has(integration.id) && (
                      <button
                        type="button"
                        onClick={() => handleTest(integration)}
                        disabled={testing[integration.id] || saving[integration.id] || changed}
                        className="btn-secondary min-h-[44px] flex-1 sm:min-h-0 sm:flex-none"
                      >
                        {testing[integration.id] ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaFlask aria-hidden="true" />}
                        {testing[integration.id] ? 'Testing…' : 'Test connection'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSave(integration)}
                      disabled={saving[integration.id] || !changed}
                      className="btn-primary min-h-[44px] flex-1 sm:min-h-0 sm:flex-none"
                    >
                      {saving[integration.id] ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaSave aria-hidden="true" />}
                      {saving[integration.id] ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function TestResultPanel({ result }: { result: TestResult }) {
  return (
    <div
      className={`mt-3 rounded border ${
        result.ok ? 'border-green-500/40 bg-green-500/5' : 'border-red-500/40 bg-red-500/5'
      }`}
    >
      <div
        className={`flex items-center gap-2 px-3 py-2 text-sm font-semibold ${
          result.ok ? 'text-green-400' : 'text-red-400'
        }`}
      >
        {result.ok ? <FaCheckCircle className="shrink-0" aria-hidden="true" /> : <FaTimesCircle className="shrink-0" aria-hidden="true" />}
        <span>{result.summary}</span>
      </div>
      {result.checks.length > 0 && (
        <ul className="px-3 pb-3 space-y-1 text-xs">
          {result.checks.map((c, i) => (
            <li
              key={i}
              className={`flex gap-2 ${c.ok ? 'text-text-secondary' : 'text-red-300'}`}
            >
              <span className="shrink-0">
                {c.ok ? (
                  <FaCheckCircle className="text-green-400" aria-hidden="true" />
                ) : (
                  <FaTimesCircle className="text-red-400" aria-hidden="true" />
                )}
              </span>
              <span className="font-mono text-text-muted">{c.name}:</span>
              <span className="flex-1 break-words">{c.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface FieldGroupProps {
  fields: IntegrationField[];
  drafts: ValueMap;
  values: ValueMap;
  revealed: Record<string, boolean>;
  onChange: (envVar: string, val: string) => void;
  onToggleReveal: (envVar: string) => void;
}

function FieldGroup({ fields, drafts, values, revealed, onChange, onToggleReveal }: FieldGroupProps) {
  // Secret fields are text inputs masked with CSS, not type="password". A
  // password field makes the browser treat the card as a login form and fill
  // the admin's own email and password into it; on 2026-12-25 that put a login
  // into the GitHub card and it was saved. Browsers without the CSS mask fall
  // back to a password field that asks not to be filled.
  const [cssMask] = useState(
    () => typeof CSS === 'undefined' || !CSS.supports || CSS.supports('-webkit-text-security', 'disc'),
  );
  // Asks browsers and password managers to leave these fields alone.
  const noAutofill = {
    autoCorrect: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    'data-1p-ignore': 'true',
    'data-lpignore': 'true',
    'data-bwignore': 'true',
    'data-form-type': 'other',
  } as const;
  // Cluster fields by `group` while preserving original order. Fields with no
  // group fall under an unnamed bucket rendered first if present.
  const groups: Array<{ name: string | null; fields: IntegrationField[] }> = [];
  for (const f of fields) {
    const groupName = f.group ?? null;
    let bucket = groups.find((g) => g.name === groupName);
    if (!bucket) {
      bucket = { name: groupName, fields: [] };
      groups.push(bucket);
    }
    bucket.fields.push(f);
  }

  return (
    <div className="space-y-4 mt-3">
      {groups.map((g, idx) => (
        <div key={idx}>
          {g.name && (
            <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wide mb-2">
              {g.name}
            </h3>
          )}
          <div className="grid gap-x-4 gap-y-3 md:grid-cols-2 items-start">
            {g.fields.map((field) => {
              const isSecret = field.type === 'secret';
              // A saved secret's preview (first and last 4 characters), never the value.
              const preview = isSecretField(field) ? (values[field.envVar] ?? '').trim() : '';
              const isLong = field.type === 'longtext';
              const isRevealed = revealed[field.envVar] ?? false;
              const draft = drafts[field.envVar] ?? '';
              const stored = (values[field.envVar] ?? '').trim() !== '';
              const masked = isSecret && !isRevealed;
              const inputType = masked && !cssMask ? 'password' : 'text';
              const inputId = `integration-field-${field.envVar}`;

              return (
                <div key={field.envVar} className={isLong ? 'md:col-span-2' : undefined}>
                  <label htmlFor={inputId} className="flex items-start justify-between gap-2 text-sm font-medium text-text-primary mb-1.5">
                    <span className="min-w-0">
                      {field.label}
                      <code className="block break-all text-xs font-normal text-text-muted">{field.envVar}</code>
                    </span>
                    {stored ? (
                      <span className="shrink-0 px-1.5 py-px rounded text-xs font-semibold bg-green-500/15 text-green-300 flex items-center gap-1">
                        <FaCheckCircle aria-hidden="true" /> Saved
                      </span>
                    ) : field.optional ? (
                      <span className="shrink-0 px-1.5 py-px rounded text-xs font-medium bg-dark-lighter text-text-muted">
                        Optional
                      </span>
                    ) : (
                      <span className="shrink-0 px-1.5 py-px rounded text-xs font-medium bg-yellow-500/15 text-yellow-300">
                        Required
                      </span>
                    )}
                  </label>

                  {field.options ? (
                    <select
                      id={inputId}
                      name={`setting-${field.envVar.toLowerCase()}`}
                      value={draft || field.example || field.options[0].value}
                      onChange={(e) => onChange(field.envVar, e.target.value)}
                      aria-describedby={field.description ? `${inputId}-hint` : undefined}
                      className="input min-h-[44px]"
                    >
                      {field.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : isLong ? (
                    <textarea
                      id={inputId}
                      value={draft}
                      onChange={(e) => onChange(field.envVar, e.target.value)}
                      placeholder={preview ? 'Saved. Paste a new key here to replace it.' : field.example || ''}
                      autoComplete="off"
                      {...noAutofill}
                      rows={4}
                      aria-describedby={field.description ? `${inputId}-hint` : undefined}
                      className="input font-mono"
                    />
                  ) : (
                    <div className="relative">
                      <input
                        id={inputId}
                        type={inputType}
                        name={`setting-${field.envVar.toLowerCase()}`}
                        value={draft}
                        onChange={(e) => onChange(field.envVar, e.target.value)}
                        placeholder={preview ? `${preview}  (type to replace)` : field.example || ''}
                        autoComplete={inputType === 'password' ? 'new-password' : 'off'}
                        {...noAutofill}
                        aria-describedby={field.description ? `${inputId}-hint` : undefined}
                        className={`input min-h-[44px]${isSecret ? ' !pr-11' : ''}${masked && cssMask ? ' adm-secret-mask' : ''}`}
                      />
                      {isSecret && (
                        <button
                          type="button"
                          onClick={() => onToggleReveal(field.envVar)}
                          className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-sm text-text-muted hover:text-cyber-cyan"
                          aria-label={isRevealed ? `Hide ${field.label}` : `Show ${field.label}`}
                          aria-pressed={isRevealed}
                        >
                          {isRevealed ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                  )}

                  {preview && (
                    <p className="text-text-muted text-xs mt-1">
                      Saved: <code dir="ltr" className="font-mono text-text-secondary">{preview}</code>
                      {draft ? ' (will be replaced when you save)' : ''}
                    </p>
                  )}
                  {field.description && (
                    <p id={`${inputId}-hint`} className="text-text-muted text-xs mt-1">{field.description}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
