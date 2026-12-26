import { ADMIN_NAV, type AdminNavEntry, type AdminRole } from './admin-nav';
import { INTEGRATIONS } from './integrations';

// Search index for the admin panel.
//
// The index is DERIVED from the single nav source (admin-nav.ts), so it can never
// drift from the sidebar, and each entry carries the roles it has there: search
// never offers a page the signed-in user would be 403'd out of. Every integration
// and credential field is appended (they route to Settings → Integrations), plus
// the pages that are reachable but deliberately absent from the sidebar.

export type AdminSearchRole = AdminRole;

export interface AdminSearchEntry {
  id: string;
  title: string;
  description: string;
  href: string;
  keywords: string[];
  /** Parent area, shown as a breadcrumb in the results list. */
  section?: string;
  roles: AdminSearchRole[];
}
/** Older name, kept for callers of the previous index. */
export type AdminSearchItem = AdminSearchEntry;

const ADMIN_ONLY: AdminSearchRole[] = ['admin'];
const ADMIN_EDITOR: AdminSearchRole[] = ['admin', 'editor'];

function flattenNav(items: AdminNavEntry[], parent?: AdminNavEntry): AdminSearchEntry[] {
  const out: AdminSearchEntry[] = [];
  for (const it of items) {
    const childHrefs = new Set((it.children || []).map((c) => c.href));
    // Skip a container parent whose href just points at one of its children
    // (e.g. "Store" → /admin/store/products) — the child entry already covers it.
    if (!it.children || !childHrefs.has(it.href)) {
      out.push({
        id: it.href.replace(/^\/admin\/?/, '').replace(/\//g, '-') || 'dashboard',
        title: it.name,
        description: it.description || '',
        href: it.href,
        keywords: it.keywords || [],
        section: parent ? parent.name : it.section,
        roles: it.roles,
      });
    }
    if (it.children) out.push(...flattenNav(it.children, it));
  }
  return out;
}

const NAV_ENTRIES = flattenNav(ADMIN_NAV);

// Every integration and credential FIELD is searchable and routes to the
// consolidated Settings → Integrations tab, so search covers "all settings" and not
// just menu destinations — e.g. "BREVO_API_KEY", "stripe", "smtp port", "telegram backup".
const tokenize = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const SETTINGS_FIELD_ENTRIES: AdminSearchEntry[] = INTEGRATIONS.flatMap((i) => [
  {
    id: `int-${i.id}`,
    title: i.name,
    description: i.description,
    href: `/admin/settings?tab=integrations&open=${i.id}`,
    keywords: ['integration', 'settings', i.id, ...tokenize(i.name)],
    section: 'Integrations',
    roles: ADMIN_ONLY,
  },
  ...i.fields.map((f) => ({
    id: `int-${f.envVar}`,
    title: `${i.name} — ${f.label}`,
    description: `Configure ${f.envVar} (Settings → Integrations)`,
    href: `/admin/settings?tab=integrations&open=${i.id}`,
    keywords: [f.envVar, f.envVar.toLowerCase(), i.id, ...tokenize(f.label)],
    section: 'Integrations',
    roles: ADMIN_ONLY,
  })),
]);

// Reachable but not in the sidebar: search is the only way to find them. (Offices and
// Social Links are pages of host sites that add them, such as rhcsolutions.com.)
const UNLISTED_ENTRIES: AdminSearchEntry[] = [
  { id: 'offices', title: 'Offices', description: 'Office locations shown on the contact page', href: '/admin/offices', roles: ADMIN_EDITOR,
    keywords: ['offices', 'locations', 'address', 'branches', 'map', 'globe', 'contact'] },
  { id: 'social', title: 'Social Links', description: 'Profile URLs and messaging handles', href: '/admin/social', roles: ADMIN_EDITOR,
    keywords: ['social', 'links', 'profiles', 'linkedin', 'facebook', 'instagram', 'x', 'twitter', 'whatsapp', 'telegram', 'messaging'] },
];

// Extra entries registered by feature code. Kept separate so the nav-derived base stays clean.
const EXTRA_ENTRIES: AdminSearchEntry[] = [];
export function registerSearchEntries(entries: AdminSearchEntry[]) {
  for (const e of entries) {
    if (!EXTRA_ENTRIES.some((x) => x.id === e.id)) EXTRA_ENTRIES.push(e);
  }
}

export const ADMIN_SEARCH_INDEX: AdminSearchEntry[] = [...NAV_ENTRIES, ...SETTINGS_FIELD_ENTRIES, ...UNLISTED_ENTRIES];

/**
 * Score one item against a single lowercase token.
 * Returns 0 when the token does not appear anywhere in the item.
 */
function scoreToken(item: AdminSearchEntry, token: string): number {
  let score = 0;
  const title = item.title.toLowerCase();

  if (title === token) score += 100;
  else if (title.startsWith(token)) score += 50;
  else if (title.includes(token)) score += 30;

  if (item.description.toLowerCase().includes(token)) score += 15;
  if (item.section?.toLowerCase().includes(token)) score += 10;

  for (const keyword of item.keywords) {
    if (keyword === token) score += 40;
    else if (keyword.startsWith(token)) score += 20;
    else if (keyword.includes(token)) score += 10;
  }

  return score;
}

/**
 * Fuzzy search over the admin index.
 *
 * Multi-word queries are AND-matched token by token ("blocked ip", "cookie consent",
 * "top pages" all work): every token must hit something.
 *
 * @param role when given, results the role cannot open are dropped.
 */
export function searchAdmin(query: string, role?: string | null): AdminSearchEntry[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const all = [...ADMIN_SEARCH_INDEX, ...EXTRA_ENTRIES];
  const pool = role ? all.filter((item) => item.roles.includes(role as AdminSearchRole)) : all;

  return pool
    .map((item) => {
      let total = 0;
      for (const token of tokens) {
        const score = scoreToken(item, token);
        if (score === 0) return { item, score: 0 };
        total += score;
      }
      return { item, score: total };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
    .slice(0, 10)
    .map((r) => r.item);
}
