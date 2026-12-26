"use client";
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import AdminShell from "@adminpanel/components/admin/AdminShell";
import IntegrationsPanel from "@adminpanel/components/admin/IntegrationsPanel";
import {
  FaCheckCircle,
  FaChevronRight,
  FaCloud,
  FaDatabase,
  FaExclamationTriangle,
  FaHistory,
  FaSave,
  FaSlidersH,
  FaSpinner,
} from "react-icons/fa";

type SettingsTab = "general" | "integrations" | "advanced";
const TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "integrations", label: "Integrations" },
  { id: "advanced", label: "Advanced" },
];
const isTab = (v: string | null): v is SettingsTab => v === "general" || v === "integrations" || v === "advanced";

// What this form edits. Everything else in the settings document (page copy,
// navigation, footer, branding, backups) has its own screen and is never sent
// from here, so saving this form cannot overwrite it.
type GeneralForm = {
  siteName: string;
  tagline: string;
  siteUrl: string;
  email: string;
  phone: string;
  telegram: string;
  address: string;
};
type FieldErrors = Partial<Record<keyof GeneralForm, string>>;

const EMPTY: GeneralForm = { siteName: "", tagline: "", siteUrl: "", email: "", phone: "", telegram: "", address: "" };

function toForm(data: Record<string, any>): GeneralForm {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    siteName: str(data.siteName),
    tagline: str(data.tagline),
    siteUrl: str(data.siteUrl),
    email: str(data.contact?.email),
    phone: str(data.contact?.phone),
    telegram: str(data.contact?.telegram),
    address: str(data.contact?.address),
  };
}

function validate(form: GeneralForm): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.siteName.trim()) errors.siteName = "Enter the site name.";
  const url = form.siteUrl.trim();
  if (url) {
    let ok = false;
    try {
      ok = /^https?:$/.test(new URL(url).protocol);
    } catch {}
    if (!ok) errors.siteUrl = "Enter a full address that starts with https://";
  }
  const email = form.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter an email address like name@example.com";
  return errors;
}

export default function SettingsPage() {
  // useSearchParams needs a Suspense boundary above it.
  return (
    <Suspense
      fallback={
        <AdminShell title="Settings">
          <p className="text-sm text-text-secondary">Loading settings…</p>
        </AdminShell>
      }
    >
      <SettingsScreen />
    </Suspense>
  );
}

function SettingsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // The tab lives in the address (?tab=…): sidebar and search links land on the
  // right tab, the browser's back button moves between tabs, and a reload stays put.
  const tabParam = searchParams.get("tab");
  const activeTab: SettingsTab = isTab(tabParam) ? tabParam : "general";
  const openIntegration = searchParams.get("open") || "";
  const selectTab = (id: SettingsTab) => {
    router.push(id === "general" ? pathname : `${pathname}?tab=${id}`, { scroll: false });
  };

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<GeneralForm>(EMPTY);
  const [saved, setSaved] = useState<GeneralForm>(EMPTY);
  // Full settings document: read-only status (backups) and the parts of
  // `contact` this form does not show, which a save has to keep.
  const [raw, setRaw] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  // The result of the last save, shown in the save bar itself. (A toast would
  // sit on top of that bar on a phone.)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const fetchSettings = useCallback(async () => {
    setLoadError("");
    try {
      const res = await fetch("/api/cms/settings", { credentials: "include", cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) || {};
      setRaw(data);
      const next = toForm(data);
      setForm(next);
      setSaved(next);
      setErrors({});
    } catch (e) {
      console.error("Failed to load settings", e);
      setLoadError("The settings could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const dirty = useMemo(
    () => (Object.keys(form) as (keyof GeneralForm)[]).some((k) => form[k] !== saved[k]),
    [form, saved],
  );

  // Closing or reloading the page with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (key: keyof GeneralForm, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setResult(null);
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const handleSave = async () => {
    const found = validate(form);
    setErrors(found);
    const firstBad = (Object.keys(found) as (keyof GeneralForm)[])[0];
    if (firstBad) {
      setResult({ ok: false, text: "Not saved: check the marked field." });
      document.getElementById(`settings-${firstBad}`)?.focus();
      return;
    }
    setSaving(true);
    setResult(null);
    try {
      // The settings API replaces each top-level key it is sent, so `contact`
      // goes back whole: what is stored plus the four fields edited here.
      const payload = {
        siteName: form.siteName.trim(),
        tagline: form.tagline.trim(),
        siteUrl: form.siteUrl.trim(),
        contact: {
          ...(raw.contact && typeof raw.contact === "object" ? raw.contact : {}),
          email: form.email.trim(),
          phone: form.phone.trim(),
          telegram: form.telegram.trim(),
          address: form.address.trim(),
        },
      };
      const res = await fetch("/api/cms/settings", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const text = await res.text();
        let reason = text;
        try {
          reason = JSON.parse(text).error || text;
        } catch {}
        const why = res.status === 401 ? "you are signed out. Sign in again in another tab, then save" : (reason || `the server answered ${res.status}`).slice(0, 200);
        setResult({ ok: false, text: `Not saved: ${why}.` });
        return;
      }
      await fetchSettings();
      setResult({ ok: true, text: "Saved" });
    } catch (e) {
      console.error("Save settings failed", e);
      setResult({ ok: false, text: "Not saved: the request did not reach the server. Check the connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setForm(saved);
    setErrors({});
    setResult(null);
  };

  // Shown read-only: each is enforced outside this form (the TLS proxy or
  // CDN in front of the site, the admin login gate, the backup scheduler).
  const servedOverHttps = typeof window !== "undefined" && window.location.protocol === "https:";
  const scheduler = raw.scheduler as
    | { enabled?: boolean; frequency?: string; time?: string; dayOfWeek?: string }
    | undefined;
  const backupSchedule =
    scheduler?.frequency === "weekly" && scheduler.dayOfWeek
      ? `weekly on ${scheduler.dayOfWeek.charAt(0).toUpperCase()}${scheduler.dayOfWeek.slice(1)}`
      : scheduler?.frequency || "daily";
  const securityStatus: { label: string; detail: string; on: boolean; href?: string; linkLabel?: string }[] = [
    {
      label: "HTTPS",
      detail: servedOverHttps
        ? "This admin is served over HTTPS. The redirect from http:// is set on the proxy or CDN in front of the site."
        : "This admin is not served over HTTPS. Put the site behind TLS before going live.",
      on: servedOverHttps,
    },
    {
      label: "Two-factor sign-in",
      detail: "Required for every admin account. Nobody gets in until it is set up.",
      on: true,
      href: "/admin/users",
      linkLabel: "Manage users",
    },
    {
      label: "Automatic backups",
      detail: scheduler?.enabled
        ? `Runs ${backupSchedule} at ${scheduler.time || "02:00"}.`
        : "The backup schedule is switched off.",
      on: !!scheduler?.enabled,
      href: "/admin/backups",
      linkLabel: "Manage backups",
    },
  ];

  return (
    <AdminShell title="Settings">
      <div className="mb-5">
        <h1 className="heading-xl">Settings</h1>
        <p className="text-text-secondary text-sm mt-1">
          Site details, connections to other services, and system settings.
        </p>
      </div>

      <div role="tablist" aria-label="Settings sections" className="flex gap-1 border-b border-dark-border mb-6 overflow-x-auto">
        {TABS.map(({ id, label }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`settings-tab-${id}`}
              aria-selected={selected}
              aria-controls={`settings-panel-${id}`}
              onClick={() => selectTab(id)}
              className={`inline-flex min-h-[44px] items-center gap-2 px-4 -mb-px border-b-2 text-sm font-semibold whitespace-nowrap ${
                selected
                  ? "border-[var(--adm-accent)] text-[var(--adm-accent)]"
                  : "border-transparent text-text-secondary hover:text-text-primary"
              }`}
            >
              {label}
              {id === "general" && dirty && (
                <span className="rounded-full bg-yellow-500/15 px-1.5 py-px text-[11px] font-semibold text-yellow-300">
                  Unsaved
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === "integrations" && (
        <div role="tabpanel" id="settings-panel-integrations" aria-labelledby="settings-tab-integrations">
          <IntegrationsPanel open={openIntegration} />
        </div>
      )}

      {activeTab === "advanced" && (
        <div role="tabpanel" id="settings-panel-advanced" aria-labelledby="settings-tab-advanced">
          <div className="card-cyber divide-y divide-dark-border overflow-hidden p-0">
            {[
              {
                href: "/admin/settings/environment",
                icon: <FaSlidersH aria-hidden="true" />,
                title: "Environment settings",
                text: "The address used for sign-in, the mail server, analytics and other values the site is built with.",
              },
              {
                href: "/admin/cloudflare",
                icon: <FaCloud aria-hidden="true" />,
                title: "Cloudflare",
                text: "Cache, DNS and firewall status for the site.",
              },
              {
                href: "/admin/backups",
                icon: <FaDatabase aria-hidden="true" />,
                title: "Backups",
                text: "The backup schedule, stored backups and restore.",
              },
              {
                href: "/admin/audit",
                icon: <FaHistory aria-hidden="true" />,
                title: "Audit log",
                text: "Who changed what in this admin, and when.",
              },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-[56px] items-center gap-3 px-4 py-3 hover:bg-dark-lighter"
              >
                <span className="shrink-0 text-text-muted">{item.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-text-primary">{item.title}</span>
                  <span className="block text-sm text-text-muted">{item.text}</span>
                </span>
                <FaChevronRight className="shrink-0 text-xs text-text-muted" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {activeTab === "general" && (
        <div role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general">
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
                  fetchSettings();
                }}
                className="btn-secondary mt-3"
              >
                Try again
              </button>
            </div>
          ) : (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (dirty && !saving) handleSave();
              }}
            >
              <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
                <section className="card-cyber p-5" aria-labelledby="settings-site-heading">
                  <h2 id="settings-site-heading" className="heading-md">Site</h2>
                  <p className="text-sm text-text-muted mt-1 mb-4">The name and tagline shown in the site header.</p>
                  <div className="space-y-4">
                    <Field id="settings-siteName" label="Site name" error={errors.siteName}>
                      {(p) => (
                        <input {...p} type="text" autoComplete="off" value={form.siteName} onChange={(e) => set("siteName", e.target.value)} />
                      )}
                    </Field>
                    <Field id="settings-tagline" label="Tagline" hint="A short line shown with the name.">
                      {(p) => (
                        <input {...p} type="text" autoComplete="off" value={form.tagline} onChange={(e) => set("tagline", e.target.value)} />
                      )}
                    </Field>
                    <Field
                      id="settings-siteUrl"
                      label="Site address"
                      error={errors.siteUrl}
                      hint={
                        <>
                          Kept for reference and exports. The address used for sign-in is in{" "}
                          <Link href="/admin/settings/environment" className="text-cyber-cyan hover:underline">
                            Environment settings
                          </Link>
                          .
                        </>
                      }
                    >
                      {(p) => (
                        <input
                          {...p}
                          type="url"
                          inputMode="url"
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          placeholder="https://example.com"
                          value={form.siteUrl}
                          onChange={(e) => set("siteUrl", e.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                </section>

                <section className="card-cyber p-5" aria-labelledby="settings-contact-heading">
                  <h2 id="settings-contact-heading" className="heading-md">Contact details</h2>
                  <p className="text-sm text-text-muted mt-1 mb-4">
                    How visitors reach you. Shown wherever the site lists contact details.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="settings-email" label="Email" error={errors.email}>
                      {(p) => (
                        <input
                          {...p}
                          type="email"
                          inputMode="email"
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          placeholder="name@example.com"
                          value={form.email}
                          onChange={(e) => set("email", e.target.value)}
                        />
                      )}
                    </Field>
                    <Field id="settings-phone" label="Phone" hint="Include the country code.">
                      {(p) => (
                        <input {...p} type="tel" inputMode="tel" autoComplete="off" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
                      )}
                    </Field>
                    <Field id="settings-telegram" label="Telegram">
                      {(p) => (
                        <input
                          {...p}
                          type="text"
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          placeholder="@yourcompany"
                          value={form.telegram}
                          onChange={(e) => set("telegram", e.target.value)}
                        />
                      )}
                    </Field>
                    <Field id="settings-address" label="Business address" className="sm:col-span-2">
                      {(p) => (
                        <textarea {...p} rows={3} autoComplete="off" value={form.address} onChange={(e) => set("address", e.target.value)} />
                      )}
                    </Field>
                  </div>
                </section>
              </div>

              <div className="grid gap-5 mt-5 lg:grid-cols-2 lg:items-start">
                <section className="card-cyber p-5" aria-labelledby="settings-elsewhere-heading">
                  <h2 id="settings-elsewhere-heading" className="heading-md">Edited on other screens</h2>
                  <ul className="mt-2 divide-y divide-dark-border">
                    {[
                      {
                        href: "/admin/pages",
                        title: "Homepage and contact page text",
                        text: "Headlines, figures and button text, at the top of Pages.",
                      },
                      {
                        href: "/admin/footer",
                        title: "Footer and social links",
                        text: "Footer columns, contact line and social icons.",
                      },
                      { href: "/admin/menu", title: "Menu", text: "The links in the site header." },
                    ].map((item) => (
                      <li key={item.href}>
                        <Link href={item.href} className="flex min-h-[52px] items-center gap-3 py-2.5">
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-text-primary">{item.title}</span>
                            <span className="block text-sm text-text-muted">{item.text}</span>
                          </span>
                          <FaChevronRight className="shrink-0 text-xs text-text-muted" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="card-cyber p-5" aria-labelledby="settings-security-heading">
                  <h2 id="settings-security-heading" className="heading-md">Security and backups</h2>
                  <p className="text-sm text-text-muted mt-1">Status only. Each is managed where its link points.</p>
                  <ul className="mt-2 divide-y divide-dark-border">
                    {securityStatus.map((item) => (
                      <li key={item.label} className="flex items-start gap-3 py-3 last:pb-0">
                        <span className={`mt-0.5 shrink-0 ${item.on ? "text-green-400" : "text-yellow-400"}`}>
                          {item.on ? <FaCheckCircle aria-hidden="true" /> : <FaExclamationTriangle aria-hidden="true" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-text-primary">
                            {item.label}
                            <span className={`ml-2 text-xs font-semibold ${item.on ? "text-green-400" : "text-yellow-400"}`}>
                              {item.on ? "On" : "Off"}
                            </span>
                          </p>
                          <p className="text-sm text-text-muted">{item.detail}</p>
                          {item.href && (
                            <Link href={item.href} className="mt-0.5 inline-flex min-h-[36px] items-center text-sm text-cyber-cyan hover:underline">
                              {item.linkLabel}
                            </Link>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              {/* Always within reach: stays at the bottom of the screen while the form scrolls. */}
              <div className="sticky bottom-0 z-30 -mx-4 mt-5 border-t border-dark-border bg-[var(--adm-bg)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
                {result && !result.ok && (
                  <p role="alert" className="mb-2 text-sm text-red-300">
                    {result.text}
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <p
                    role="status"
                    className={`min-w-0 text-sm ${dirty ? "text-yellow-300" : result?.ok ? "text-green-300" : "text-text-muted"}`}
                  >
                    {saving ? (
                      "Saving…"
                    ) : dirty ? (
                      "Unsaved changes"
                    ) : result?.ok ? (
                      <span className="inline-flex items-center gap-1.5">
                        <FaCheckCircle aria-hidden="true" /> Saved
                      </span>
                    ) : (
                      "No changes"
                    )}
                  </p>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={discard} disabled={!dirty || saving} className="btn-secondary min-h-[44px]">
                      Discard
                    </button>
                    <button type="submit" disabled={!dirty || saving} className="btn-primary min-h-[44px]">
                      {saving ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaSave aria-hidden="true" />}
                      {saving ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      )}
    </AdminShell>
  );
}

type ControlProps = {
  id: string;
  className: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
};

/** A labelled control with an optional hint and error, wired up for screen readers. */
function Field({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (props: ControlProps) => ReactNode;
}) {
  const described = [error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ");
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-text-primary mb-1.5">
        {label}
      </label>
      {children({
        id,
        className: `input min-h-[44px]${error ? " !border-red-400" : ""}`,
        ...(error ? { "aria-invalid": true as const } : {}),
        ...(described ? { "aria-describedby": described } : {}),
      })}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-300">
          {error}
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
