'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AdminShell from '@adminpanel/components/admin/AdminShell';
import { isSecretField, secretPreview } from '@adminpanel/lib/secret-preview';
import {
  FaCheckCircle,
  FaChevronRight,
  FaExclamationTriangle,
  FaEye,
  FaEyeSlash,
  FaFlask,
  FaSave,
  FaSpinner,
  FaTimesCircle,
} from 'react-icons/fa';

type Values = Record<string, string>;

interface FieldDef {
  /** Key in the /api/admin/environment document. */
  key: string;
  /** The setting's stored name, shown under the label so it can be searched for. */
  envVar: string;
  label: string;
  placeholder?: string;
  hint?: string;
  secret?: boolean;
  long?: boolean;
  /** Read when the site is built: a change shows only after the next deploy. */
  build?: boolean;
}

interface Group {
  title?: string;
  text?: string;
  fields: FieldDef[];
}

interface BotDef {
  id: string;
  name: string;
  text: string;
  token: FieldDef;
  chat: FieldDef;
}

type TabId = 'auth' | 'google' | 'cloudflare' | 'email' | 'recaptcha' | 'telegram' | 'site';

const TABS: { id: TabId; label: string; groups: Group[] }[] = [
  {
    id: 'auth',
    label: 'Sign-in',
    groups: [
      {
        fields: [
          {
            key: 'nextauthUrl',
            envVar: 'NEXTAUTH_URL',
            label: 'Site address for sign-in',
            placeholder: 'https://example.com',
            hint: 'The public address of this site. Sign-in is tied to it.',
            build: true,
          },
          {
            key: 'nextauthSecret',
            envVar: 'NEXTAUTH_SECRET',
            label: 'Sign-in secret',
            hint: 'Signs every admin session. Changing it signs everyone out, and nobody can sign in again until the site is rebuilt.',
            secret: true,
            build: true,
          },
        ],
      },
    ],
  },
  {
    id: 'google',
    label: 'Google',
    groups: [
      {
        title: 'Analytics service account',
        text: 'Lets the dashboard read Google Analytics and Search Console.',
        fields: [
          { key: 'ga4PropertyId', envVar: 'NEXT_PUBLIC_GA_PROPERTY_ID', label: 'GA4 property ID', placeholder: '123456789', build: true },
          { key: 'ga4ServiceAccountEmail', envVar: 'NEXT_PUBLIC_GA_SERVICE_ACCOUNT_EMAIL', label: 'Service account email', placeholder: 'name@project.iam.gserviceaccount.com', build: true },
          { key: 'ga4ProjectId', envVar: 'NEXT_PUBLIC_GA_PROJECT_ID', label: 'Project ID', placeholder: 'my-project', build: true },
          { key: 'ga4KeyId', envVar: 'NEXT_PUBLIC_GA_KEY_ID', label: 'Key ID', build: true },
          { key: 'ga4PrivateKey', envVar: 'GA_PRIVATE_KEY', label: 'Private key', placeholder: '-----BEGIN PRIVATE KEY-----', secret: true, long: true },
        ],
      },
    ],
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    groups: [
      {
        title: 'Account',
        fields: [
          { key: 'cloudflareApiToken', envVar: 'CLOUDFLARE_API_TOKEN', label: 'API token', secret: true },
          { key: 'cloudflareAccountId', envVar: 'CLOUDFLARE_ACCOUNT_ID', label: 'Account ID' },
          { key: 'cloudflareZoneId', envVar: 'NEXT_PUBLIC_CLOUDFLARE_ZONE_ID', label: 'Zone ID', build: true },
        ],
      },
      {
        title: 'Turnstile',
        text: 'The check that keeps bots out of forms and the sign-in page.',
        fields: [
          { key: 'cloudflareTurnstileSiteKey', envVar: 'NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY', label: 'Site key', build: true },
          { key: 'cloudflareTurnstileSecretKey', envVar: 'CLOUDFLARE_TURNSTILE_SECRET_KEY', label: 'Secret key', secret: true },
        ],
      },
    ],
  },
  {
    id: 'email',
    label: 'Email',
    groups: [
      {
        title: 'Mail server (SMTP)',
        text: 'The account the site sends email through.',
        fields: [
          { key: 'smtpHost', envVar: 'SMTP_HOST', label: 'Server', placeholder: 'smtp.example.com' },
          { key: 'smtpPort', envVar: 'SMTP_PORT', label: 'Port', placeholder: '587' },
          { key: 'smtpUser', envVar: 'SMTP_USER', label: 'User name', placeholder: 'name@example.com' },
          { key: 'smtpPass', envVar: 'SMTP_PASS', label: 'Password', secret: true },
        ],
      },
      {
        title: 'Replies',
        fields: [{ key: 'contactEmail', envVar: 'CONTACT_EMAIL', label: 'Contact email (reply-to)', placeholder: 'name@example.com' }],
      },
    ],
  },
  {
    id: 'recaptcha',
    label: 'reCAPTCHA',
    groups: [
      {
        fields: [
          { key: 'recaptchaSiteKey', envVar: 'NEXT_PUBLIC_RECAPTCHA_SITE_KEY', label: 'Site key', build: true },
          { key: 'recaptchaSecretKey', envVar: 'RECAPTCHA_SECRET_KEY', label: 'Secret key', secret: true },
        ],
      },
    ],
  },
  { id: 'telegram', label: 'Telegram', groups: [] },
  {
    id: 'site',
    label: 'Site',
    groups: [
      {
        fields: [
          { key: 'siteUrl', envVar: 'NEXT_PUBLIC_SITE_URL', label: 'Public site address', placeholder: 'https://example.com', build: true },
          { key: 'bookingUrl', envVar: 'NEXT_PUBLIC_BOOKING_URL', label: 'Booking link', placeholder: 'https://…', build: true },
          { key: 'gaId', envVar: 'NEXT_PUBLIC_GA_ID', label: 'Google Analytics ID', placeholder: 'G-XXXXXXXXXX', build: true },
          { key: 'gtmId', envVar: 'NEXT_PUBLIC_GTM_ID', label: 'Google Tag Manager ID', placeholder: 'GTM-XXXXXXX', build: true },
          { key: 'ipinfoToken', envVar: 'IPINFO_TOKEN', label: 'IPinfo token', secret: true },
        ],
      },
    ],
  },
];

const bot = (id: string, name: string, text: string, key: string, env: string): BotDef => ({
  id,
  name,
  text,
  token: { key: `${key}BotToken`, envVar: `${env}_BOT_TOKEN`, label: 'Bot token', secret: true },
  chat: { key: `${key}ChatId`, envVar: `${env}_CHAT_ID`, label: 'Chat ID' },
});
const BOTS: BotDef[] = [
  bot('contact', 'Contact form bot', 'Messages from the contact form.', 'telegramContact', 'TELEGRAM_CONTACT'),
  bot('resume', 'Careers bot', 'Job applications.', 'telegramResume', 'TELEGRAM_RESUME'),
  bot('backup', 'Backup bot', 'Backup results and copies.', 'telegramBackup', 'TELEGRAM_BACKUP'),
  bot('login', 'Login alert bot', 'Sign-ins to this admin.', 'telegramLoginAlert', 'TELEGRAM_LOGIN_ALERT'),
];

const TAB_FIELDS: Record<TabId, FieldDef[]> = Object.fromEntries(
  TABS.map((t) => [t.id, t.id === 'telegram' ? BOTS.flatMap((b) => [b.token, b.chat]) : t.groups.flatMap((g) => g.fields)]),
) as Record<TabId, FieldDef[]>;
const ALL_FIELDS = Object.values(TAB_FIELDS).flat();
const SECRET_KEY = 'nextauthSecret';
/**
 * Saved secrets arrive only as a preview (first and last 4 characters). Their
 * inputs start empty; typing a value replaces the saved one.
 */
const isSecret = (f: FieldDef) => !!f.secret || isSecretField({ envVar: f.envVar });
const SECRET_FIELD_KEYS = new Set(ALL_FIELDS.filter(isSecret).map((f) => f.key));
const draftsFrom = (v: Values): Values =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_FIELD_KEYS.has(k) ? '' : x]));

type Result = { ok: boolean; text: string };

export default function EnvironmentSettingsPage() {
  const [activeTab, setActiveTab] = useState<TabId>('auth');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [stored, setStored] = useState<Values>({});
  const [draft, setDraft] = useState<Values>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [confirmSecret, setConfirmSecret] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, Result | null>>({});

  // Secret fields are text inputs masked with CSS, not type="password": a password
  // field makes browsers treat the page as a login form and fill the admin's own
  // password into it. Browsers without the CSS mask get a password field that asks
  // not to be filled.
  const [cssMask] = useState(
    () => typeof CSS === 'undefined' || !CSS.supports || CSS.supports('-webkit-text-security', 'disc'),
  );

  const loadSettings = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetch('/api/admin/environment', { credentials: 'include', cache: 'no-store' });
      if (res.status === 401) throw new Error('You are signed out. Sign in again, then reload this page.');
      if (!res.ok) throw new Error(`The settings could not be loaded (the server answered ${res.status}).`);
      const data = (await res.json()) || {};
      const next: Values = {};
      for (const f of ALL_FIELDS) next[f.key] = typeof data[f.key] === 'string' ? data[f.key] : '';
      setStored(next);
      setDraft(draftsFrom(next));
    } catch (e: any) {
      setLoadError(e?.message || 'The settings could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Changed = something typed that differs from what is stored. An emptied field
  // is not a change: stored values are replaced here, not removed.
  const isChanged = useCallback(
    (key: string) => {
      const typed = (draft[key] ?? '').trim();
      return typed !== '' && typed !== (stored[key] ?? '');
    },
    [draft, stored],
  );
  const changedKeys = useMemo(() => ALL_FIELDS.filter((f) => isChanged(f.key)).map((f) => f.key), [isChanged]);
  const dirty = changedKeys.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (key: string, value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setResult(null);
    setConfirmSecret(false);
  };

  const save = async (secretConfirmed = false) => {
    if (!dirty || saving) return;
    if (changedKeys.includes(SECRET_KEY) && !secretConfirmed) {
      setConfirmSecret(true);
      return;
    }
    setConfirmSecret(false);
    setSaving(true);
    setResult(null);
    const changes: Values = {};
    for (const key of changedKeys) changes[key] = draft[key].trim();
    try {
      const res = await fetch('/api/admin/environment', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      let data: any = null;
      try {
        data = JSON.parse(await res.text());
      } catch {}
      if (!res.ok || !data?.success) {
        const why =
          res.status === 401
            ? 'you are signed out. Sign in again in another tab, then save'
            : data?.message || data?.error || `the server answered ${res.status}`;
        setResult({ ok: false, text: `Not saved: ${why}.` });
        return;
      }
      setStored((s) => ({
        ...s,
        ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, SECRET_FIELD_KEYS.has(k) ? secretPreview(v) : v])),
      }));
      setDraft((d) => ({ ...d, ...draftsFrom(changes) }));
      const needsDeploy = ALL_FIELDS.some((f) => f.build && f.key in changes);
      setResult({
        ok: true,
        text: needsDeploy ? 'Saved. Values marked “after the next deploy” apply once the site is rebuilt.' : 'Saved',
      });
    } catch {
      setResult({ ok: false, text: 'Not saved: the request did not reach the server. Check the connection and try again.' });
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft(stored);
    setResult(null);
    setConfirmSecret(false);
  };

  const testBot = async (b: BotDef) => {
    const botToken = (draft[b.token.key] ?? '').trim();
    const chatId = (draft[b.chat.key] ?? '').trim();
    if (!botToken || !chatId) {
      setTestResults((r) => ({ ...r, [b.id]: { ok: false, text: 'Enter the bot token and the chat ID first.' } }));
      return;
    }
    setTesting(b.id);
    setTestResults((r) => ({ ...r, [b.id]: null }));
    try {
      const res = await fetch('/api/admin/telegram/test', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken, chatId, botName: b.name }),
      });
      let data: any = null;
      try {
        data = JSON.parse(await res.text());
      } catch {}
      setTestResults((r) => ({
        ...r,
        [b.id]: {
          ok: !!data?.success,
          text: String(data?.message || data?.error || `The test did not run: the server answered ${res.status}.`),
        },
      }));
    } catch {
      setTestResults((r) => ({ ...r, [b.id]: { ok: false, text: 'The test did not run: the request did not reach the server.' } }));
    } finally {
      setTesting(null);
    }
  };

  const field = (f: FieldDef, className?: string) => (
    <EnvField
      key={f.key}
      def={f}
      className={className}
      value={draft[f.key] ?? ''}
      preview={SECRET_FIELD_KEYS.has(f.key) ? stored[f.key] ?? '' : ''}
      changed={isChanged(f.key)}
      shown={!!shown[f.key]}
      cssMask={cssMask}
      onChange={(v) => change(f.key, v)}
      onToggle={() => setShown((s) => ({ ...s, [f.key]: !s[f.key] }))}
    />
  );

  const tab = TABS.find((t) => t.id === activeTab)!;

  return (
    <AdminShell title="Environment settings">
      <div className="mb-5">
        <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-sm text-text-muted">
          <Link href="/admin/settings?tab=advanced" className="inline-flex min-h-[32px] items-center text-cyber-cyan hover:underline">
            Settings
          </Link>
          <FaChevronRight className="text-[10px]" aria-hidden="true" />
          <span>Environment</span>
        </nav>
        <h1 className="heading-xl">Environment settings</h1>
        <p className="text-text-secondary text-sm mt-1">
          Values the site is built and started with, kept in the site database. A field marked “after the next
          deploy” takes effect once the site is rebuilt.
        </p>
      </div>

      <div role="tablist" aria-label="Environment sections" className="flex gap-1 border-b border-dark-border mb-6 overflow-x-auto">
        {TABS.map(({ id, label }) => {
          const selected = activeTab === id;
          const pending = TAB_FIELDS[id].filter((f) => isChanged(f.key)).length;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`env-tab-${id}`}
              aria-selected={selected}
              aria-controls="env-panel"
              onClick={() => setActiveTab(id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-3.5 -mb-px border-b-2 text-sm font-semibold whitespace-nowrap ${
                selected
                  ? 'border-[var(--adm-accent)] text-[var(--adm-accent)]'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {label}
              {pending > 0 && (
                <span className="rounded-full bg-yellow-500/15 px-1.5 py-px text-[11px] font-semibold text-yellow-300">
                  <span className="sr-only">unsaved: </span>
                  {pending}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary">
          <FaSpinner className="animate-spin" aria-hidden="true" /> Loading settings…
        </p>
      ) : loadError ? (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              loadSettings();
            }}
            className="btn-secondary mt-3 min-h-[44px]"
          >
            Try again
          </button>
        </div>
      ) : (
        <form
          noValidate
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div role="tabpanel" id="env-panel" aria-labelledby={`env-tab-${activeTab}`} className="space-y-5">
            {activeTab !== 'telegram' &&
              tab.groups.map((g, i) => (
                <section key={i} className="card-cyber p-5">
                  {g.title && <h2 className="heading-md">{g.title}</h2>}
                  {g.text && <p className="text-sm text-text-muted mt-1">{g.text}</p>}
                  <div className={`grid gap-4 md:grid-cols-2 md:items-start${g.title || g.text ? ' mt-4' : ''}`}>
                    {g.fields.map((f) => field(f, f.long ? 'md:col-span-2' : undefined))}
                  </div>
                </section>
              ))}

            {activeTab === 'telegram' && (
              <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
                {BOTS.map((b) => {
                  const res = testResults[b.id];
                  return (
                    <section key={b.id} className="card-cyber p-5">
                      <h2 className="heading-md">{b.name}</h2>
                      <p className="text-sm text-text-muted mt-1">{b.text}</p>
                      <div className="mt-4 space-y-4">
                        {field(b.token)}
                        {field(b.chat)}
                      </div>
                      {res && (
                        <div
                          role={res.ok ? 'status' : 'alert'}
                          className={`mt-3 flex items-start gap-2 rounded border px-3 py-2 text-sm ${
                            res.ok ? 'border-green-500/30 bg-green-500/10 text-green-300' : 'border-red-500/30 bg-red-500/10 text-red-300'
                          }`}
                        >
                          <span className="mt-0.5 shrink-0">
                            {res.ok ? <FaCheckCircle aria-hidden="true" /> : <FaTimesCircle aria-hidden="true" />}
                          </span>
                          <span className="min-w-0 break-words">{res.text}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => testBot(b)}
                        disabled={testing === b.id}
                        className="btn-secondary mt-4 min-h-[44px] w-full sm:w-auto"
                      >
                        {testing === b.id ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaFlask aria-hidden="true" />}
                        {testing === b.id ? 'Sending…' : 'Send a test message'}
                      </button>
                    </section>
                  );
                })}
              </div>
            )}

            <p className="text-sm text-text-muted">
              Keys for other services are on the{' '}
              <Link href="/admin/settings?tab=integrations" className="text-cyber-cyan hover:underline">
                Integrations
              </Link>{' '}
              tab.
            </p>
          </div>

          {/* Stays at the bottom of the screen; one Save covers every tab. */}
          <div className="sticky bottom-0 z-30 -mx-4 mt-5 border-t border-dark-border bg-[var(--adm-bg)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            {confirmSecret ? (
              <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="flex min-w-0 flex-1 basis-64 items-start gap-2 text-sm text-yellow-200">
                  <FaExclamationTriangle className="mt-0.5 shrink-0 text-yellow-400" aria-hidden="true" />
                  <span>
                    You changed the sign-in secret. Everyone will be signed out, and nobody can sign in again until the
                    site is rebuilt.
                  </span>
                </p>
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={() => setConfirmSecret(false)} className="btn-secondary min-h-[44px]">
                    Cancel
                  </button>
                  <button type="button" onClick={() => save(true)} className="btn-danger min-h-[44px]">
                    Save anyway
                  </button>
                </div>
              </div>
            ) : (
              <>
                {result && (!result.ok || result.text !== 'Saved') && (
                  <p role={result.ok ? 'status' : 'alert'} className={`mb-2 text-sm ${result.ok ? 'text-green-300' : 'text-red-300'}`}>
                    {result.text}
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <p role="status" className={`min-w-0 text-sm ${dirty ? 'text-yellow-300' : result?.ok ? 'text-green-300' : 'text-text-muted'}`}>
                    {saving ? (
                      'Saving…'
                    ) : dirty ? (
                      `${changedKeys.length} unsaved ${changedKeys.length === 1 ? 'change' : 'changes'}`
                    ) : result?.ok ? (
                      <span className="inline-flex items-center gap-1.5">
                        <FaCheckCircle aria-hidden="true" /> Saved
                      </span>
                    ) : (
                      'No changes'
                    )}
                  </p>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={discard} disabled={!dirty || saving} className="btn-secondary min-h-[44px]">
                      Discard
                    </button>
                    <button type="submit" disabled={!dirty || saving} className="btn-primary min-h-[44px]">
                      {saving ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaSave aria-hidden="true" />}
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </form>
      )}
    </AdminShell>
  );
}

function EnvField({
  def,
  value,
  preview,
  changed,
  shown,
  cssMask,
  className,
  onChange,
  onToggle,
}: {
  def: FieldDef;
  value: string;
  /** A saved secret's first and last 4 characters; '' when none is saved. */
  preview: string;
  changed: boolean;
  shown: boolean;
  cssMask: boolean;
  className?: string;
  onChange: (value: string) => void;
  onToggle: () => void;
}) {
  const id = `env-${def.key}`;
  const masked = !!def.secret && !shown;
  const hint = [def.hint, def.build ? 'Takes effect after the next deploy.' : ''].filter(Boolean).join(' ');
  // Asks browsers and password managers to leave these fields alone.
  const noAutofill = {
    autoComplete: 'off',
    autoCorrect: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    'data-1p-ignore': 'true',
    'data-lpignore': 'true',
    'data-bwignore': 'true',
    'data-form-type': 'other',
  } as const;
  const control = `input${masked && cssMask ? ' adm-secret-mask' : ''}`;

  return (
    <div className={className}>
      <div className="mb-1.5 flex items-start justify-between gap-2">
        <label htmlFor={id} className="min-w-0 text-sm font-medium text-text-primary">
          {def.label}
          <code className="block break-all text-xs font-normal text-text-muted">{def.envVar}</code>
        </label>
        {changed && (
          <span className="shrink-0 rounded bg-yellow-500/15 px-1.5 py-px text-xs font-medium text-yellow-300">Changed</span>
        )}
      </div>
      <div className="relative">
        {def.long ? (
          <textarea
            id={id}
            name={`setting-${def.envVar.toLowerCase()}`}
            rows={5}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={preview ? 'Saved. Paste a new value here to replace it.' : def.placeholder}
            aria-describedby={hint ? `${id}-hint` : undefined}
            {...noAutofill}
            className={`${control} font-mono${def.secret ? ' !pr-11' : ''}`}
          />
        ) : (
          <input
            id={id}
            name={`setting-${def.envVar.toLowerCase()}`}
            type={masked && !cssMask ? 'password' : 'text'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={preview ? `${preview}  (type to replace)` : def.placeholder}
            aria-describedby={hint ? `${id}-hint` : undefined}
            {...noAutofill}
            autoComplete={masked && !cssMask ? 'new-password' : 'off'}
            className={`${control} min-h-[44px]${def.secret ? ' !pr-11' : ''}`}
          />
        )}
        {def.secret && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={shown ? `Hide ${def.label}` : `Show ${def.label}`}
            aria-pressed={shown}
            className={`absolute right-0 top-0 inline-flex w-11 items-center justify-center text-sm text-text-muted hover:text-cyber-cyan ${
              def.long ? 'h-11' : 'h-full'
            }`}
          >
            {shown ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
          </button>
        )}
      </div>
      {preview && (
        <p className="mt-1 text-xs text-text-muted">
          Saved: <code dir="ltr" className="font-mono text-text-secondary">{preview}</code>
          {value ? ' (will be replaced when you save)' : ''}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
