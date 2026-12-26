/**
 * Single source of truth for the admin navigation tree. Consumed by BOTH
 * src/components/admin/AdminShell.tsx (renders the sidebar) and
 * src/lib/admin-search.ts (builds the search index). Previously these were two
 * hand-maintained lists that drifted apart — new pages appeared in the sidebar
 * but not in search (and vice-versa). Keep this the only place nav lives.
 *
 * Pure data only (no React/icon imports) so it can be imported by non-React code.
 * `iconName` is a react-icons/fa component name resolved to a component in
 * AdminShell's NAV_ICONS map. `hidden` entries are searchable but not rendered in
 * the sidebar (e.g. the top-bar account page, deep settings pages).
 * `section` groups top-level entries under a sidebar heading, in
 * ADMIN_NAV_SECTIONS order; entries without one sit at the top, unlabelled.
 */

export type AdminRole = 'admin' | 'editor';

export const ADMIN_NAV_SECTIONS = ['Content', 'Commerce', 'Growth', 'Site', 'Operations'] as const;
export type AdminNavSection = (typeof ADMIN_NAV_SECTIONS)[number];

export interface AdminNavEntry {
  name: string;
  href: string;
  iconName: string;
  roles: AdminRole[];
  description?: string;
  keywords?: string[];
  hidden?: boolean; // searchable but not shown in the sidebar
  section?: AdminNavSection; // sidebar group heading (top level only)
  children?: AdminNavEntry[];
}

export const ADMIN_NAV: AdminNavEntry[] = [
  { name: 'Dashboard', href: '/admin/dashboard', iconName: 'FaHome', roles: ['admin', 'editor'], description: 'View dashboard overview', keywords: ['dashboard', 'overview', 'stats', 'home'] },
  { name: 'Analytics', href: '/admin/analytics', iconName: 'FaChartLine', roles: ['admin', 'editor'], description: 'View site analytics and traffic', keywords: ['analytics', 'stats', 'traffic', 'visitors', 'engagement', 'ga4', 'google analytics'],
    children: [
      { name: 'Setup', href: '/admin/analytics/setup', iconName: 'FaCog', roles: ['admin', 'editor'], description: 'Connect the GA4 property and service account', keywords: ['analytics', 'setup', 'connect', 'ga4', 'property id', 'service account', 'credentials'] },
    ],
  },
  { name: 'Pages', section: 'Content', href: '/admin/pages', iconName: 'FaFileAlt', roles: ['admin', 'editor'], description: 'Manage website pages', keywords: ['pages', 'content', 'create', 'edit', 'delete', 'homepage', 'contact'] },
  { name: 'Landing Pages', section: 'Content', href: '/admin/landing-pages', iconName: 'FaBullhorn', roles: ['admin', 'editor'], description: 'Manage marketing landing pages', keywords: ['landing', 'campaigns', 'marketing', 'lead', 'pages'] },
  { name: 'Demos', section: 'Content', href: '/admin/demos', iconName: 'FaDesktop', roles: ['admin', 'editor'], description: 'Live product demos on synthetic data: landing pages, menu and SEO', keywords: ['demos', 'demo', 'products', 'live demo', 'showcase', 'sandbox', 'engine'] },
  {
    name: 'Store', section: 'Commerce', href: '/admin/store/products', iconName: 'FaStore', roles: ['admin', 'editor'],
    children: [
      { name: 'Products', href: '/admin/store/products', iconName: 'FaBoxOpen', roles: ['admin', 'editor'], description: 'Manage store products, prices, variants and stock', keywords: ['store', 'shop', 'products', 'ecommerce', 'catalog', 'price', 'variants', 'stock', 'inventory'] },
      { name: 'Orders', href: '/admin/store/orders', iconName: 'FaShoppingCart', roles: ['admin', 'editor'], description: 'View and fulfil store orders', keywords: ['store', 'orders', 'sales', 'fulfil', 'fulfill', 'payments', 'stripe', 'checkout'] },
      { name: 'Gift Cards', href: '/admin/store/gift-cards', iconName: 'FaGift', roles: ['admin', 'editor'], description: 'Issue, redeem and manage gift cards', keywords: ['gift', 'cards', 'voucher', 'giftcard', 'qr', 'redeem', 'balance'] },
      { name: 'Customers', href: '/admin/store/customers', iconName: 'FaUserFriends', roles: ['admin', 'editor'], description: 'Storefront customer accounts', keywords: ['store', 'customers', 'buyers', 'clients', 'accounts'] },
    ],
  },
  {
    name: 'Booking', section: 'Commerce', href: '/admin/booking/appointments', iconName: 'FaCalendarAlt', roles: ['admin', 'editor'],
    children: [
      { name: 'Appointments', href: '/admin/booking/appointments', iconName: 'FaCalendarCheck', roles: ['admin', 'editor'], description: 'View and manage appointments', keywords: ['booking', 'appointments', 'calendar', 'schedule', 'reservations'] },
      { name: 'Services', href: '/admin/booking/services', iconName: 'FaConciergeBell', roles: ['admin', 'editor'], description: 'Manage bookable services, duration and price', keywords: ['booking', 'services', 'duration', 'price', 'offerings'] },
      { name: 'Availability', href: '/admin/booking/availability', iconName: 'FaClock', roles: ['admin', 'editor'], description: 'Weekly opening hours and slot intervals', keywords: ['booking', 'availability', 'hours', 'opening', 'schedule', 'slots'] },
    ],
  },
  { name: 'Media', section: 'Content', href: '/admin/media', iconName: 'FaImages', roles: ['admin', 'editor'], description: 'Manage images and files', keywords: ['media', 'images', 'files', 'upload', 'gallery', 'logo', 'favicon'] },
  { name: 'Forms', section: 'Content', href: '/admin/forms', iconName: 'FaEdit', roles: ['admin', 'editor'], description: 'Manage contact forms and submissions', keywords: ['forms', 'submissions', 'contact', 'messages', 'inquiries'] },
  { name: 'Jobs', section: 'Content', href: '/admin/jobs', iconName: 'FaBriefcase', roles: ['admin', 'editor'], description: 'Job openings on the careers page', keywords: ['jobs', 'careers', 'openings', 'vacancies', 'positions', 'hiring'],
    children: [
      { name: 'Applications', href: '/admin/jobs/applications', iconName: 'FaList', roles: ['admin', 'editor'], description: 'Applications received for job openings', keywords: ['applications', 'applicants', 'candidates', 'cv', 'resume'] },
    ],
  },
  { name: 'Menu', section: 'Content', href: '/admin/menu', iconName: 'FaList', roles: ['admin', 'editor'], description: 'Configure site navigation', keywords: ['menu', 'navigation', 'links', 'structure'] },
  { name: 'Footer', section: 'Content', href: '/admin/footer', iconName: 'FaListAlt', roles: ['admin', 'editor'], description: 'Manage footer content and social links', keywords: ['footer', 'links', 'social', 'linkedin', 'facebook', 'instagram', 'telegram'] },
  { name: 'Theme Settings', section: 'Site', href: '/admin/theme', iconName: 'FaPalette', roles: ['admin', 'editor'], description: 'Customize site theme colors and appearance', keywords: ['theme', 'colors', 'appearance', 'branding', 'logo', 'favicon', 'styling'] },
  { name: 'Languages', section: 'Site', href: '/admin/i18n', iconName: 'FaLanguage', roles: ['admin'], description: 'Locales and machine translation', keywords: ['languages', 'i18n', 'locale', 'translation', 'translate', 'multilingual'] },
  { name: 'Users', section: 'Site', href: '/admin/users', iconName: 'FaUsers', roles: ['admin'], description: 'Manage user accounts and permissions', keywords: ['users', 'accounts', 'roles', 'permissions', 'access'] },
  { name: 'SEO', section: 'Growth', href: '/admin/seo', iconName: 'FaSearch', roles: ['admin', 'editor'], description: 'SEO, GTM, Analytics, Ahrefs, IPinfo, OG image', keywords: ['seo', 'meta', 'og image', 'gtm', 'google tag manager', 'analytics', 'ahrefs', 'ipinfo', 'sitemap', 'robots'],
    children: [
      { name: 'Search Console', href: '/admin/search-console', iconName: 'FaGoogle', roles: ['admin'], description: 'Index coverage, sitemap and page inspection links', keywords: ['search console', 'gsc', 'google', 'index', 'indexing', 'coverage', 'sitemap', 'inspection', 'crawl'] },
      { name: 'AI Visibility', href: '/admin/ai-visibility', iconName: 'FaRobot', roles: ['admin'], description: 'Is the business named by ChatGPT, Gemini, Claude and Perplexity', keywords: ['ai visibility', 'chatgpt', 'gemini', 'claude', 'perplexity', 'llm', 'answer engine', 'aeo', 'geo', 'citations', 'competitors'] },
    ],
  },
  { name: 'Social Autopilot', section: 'Growth', href: '/admin/buffer', iconName: 'FaBullhorn', roles: ['admin'], description: 'AI-generated social posts published via Buffer', keywords: ['social autopilot', 'buffer', 'posts', 'scheduling', 'ai', 'linkedin', 'facebook', 'publish', 'approval', 'campaign'] },
  { name: 'eSIMs', section: 'Growth', href: '/admin/firsty', iconName: 'FaSimCard', roles: ['admin'], description: 'Order a Firsty eSIM for a customer and hand over the install code', keywords: ['esim', 'esims', 'firsty', 'sim', 'travel', 'data plan', 'package', 'activation code', 'qr', 'roaming'] },
  { name: 'Security Checks', section: 'Growth', href: '/admin/security-checks', iconName: 'FaShieldAlt', roles: ['admin'], description: 'Every website security check, report links, PDF/HTML downloads', keywords: ['security check', 'web check', 'webcheck', 'scan', 'report', 'grade', 'leads', 'pdf', 'cloudflare fix'] },
  { name: 'Cookie Settings', section: 'Site', href: '/admin/cookies', iconName: 'FaCookie', roles: ['admin', 'editor'], description: 'Manage cookie consent and tracking', keywords: ['cookies', 'consent', 'privacy', 'gdpr', 'tracking'] },
  { name: 'Cloudflare', section: 'Site', href: '/admin/cloudflare', iconName: 'FaCloud', roles: ['admin'], description: 'Cache, DNS, Turnstile, and WAF status (API token in Settings → Integrations)', keywords: ['cloudflare', 'cdn', 'cache', 'dns', 'turnstile', 'waf'],
    children: [
      { name: 'Setup', href: '/admin/cloudflare/setup', iconName: 'FaCog', roles: ['admin'], description: 'Connect the Cloudflare account and zone', keywords: ['cloudflare', 'setup', 'connect', 'api token', 'zone id', 'account id', 'turnstile'] },
    ],
  },
  { name: 'Integrations', section: 'Site', href: '/admin/settings?tab=integrations', iconName: 'FaPlug', roles: ['admin'], description: 'Connect third-party services (under Settings)', keywords: ['integrations', 'smtp', 'telegram', 'whatsapp', 'brevo', 'stripe', 'recaptcha', 'cloudflare', 'email', 'notifications', 'api keys', 'secrets'] },
  { name: 'Backups', section: 'Operations', href: '/admin/backups', iconName: 'FaDatabase', roles: ['admin'], description: 'Manage database backups', keywords: ['backups', 'restore', 'database', 'recovery'] },
  { name: 'Updates', section: 'Operations', href: '/admin/updates', iconName: 'FaGithub', roles: ['admin'], description: 'Update from GitHub or roll back to an earlier version', keywords: ['updates', 'update', 'rollback', 'roll back', 'deploy', 'version', 'github', 'commit', 'release'] },
  { name: 'Automation', section: 'Operations', href: '/admin/automation', iconName: 'FaRobot', roles: ['admin'], description: 'Daily site audit, dependency PRs, panel updates', keywords: ['automation', 'audit', 'cron', 'schedule', 'dependencies', 'auto-fix', 'reports', 'updates'] },
  { name: 'OODA', section: 'Operations', href: '/admin/ooda', iconName: 'FaSyncAlt', roles: ['admin'], description: 'Self-improvement loop — observe, orient, decide, act', keywords: ['ooda', 'automation', 'self-healing', 'loop', 'observe', 'orient', 'decide', 'act'] },
  { name: 'Security (Aikido)', section: 'Operations', href: '/admin/aikido', iconName: 'FaShieldAlt', roles: ['admin'], description: 'Aikido scanner — issues, blocked IPs, brute-force protection', keywords: ['security', 'aikido', 'blocked', 'ips', 'brute force', 'protection', 'scanner', 'issues'] },
  { name: 'Audit Log', section: 'Operations', href: '/admin/audit', iconName: 'FaHistory', roles: ['admin'], description: 'Admin action history — who did what and when', keywords: ['audit', 'log', 'history', 'activity', 'security', 'accountability', 'trail'] },
  {
    name: 'Settings', section: 'Site', href: '/admin/settings', iconName: 'FaCog', roles: ['admin', 'editor'],
    description: 'Site identity, branding, integrations, infrastructure', keywords: ['settings', 'configuration', 'general', 'site', 'domain', 'identity', 'branding'],
    children: [
      { name: 'Environment', href: '/admin/settings/environment', iconName: 'FaCog', roles: ['admin'], description: 'Build-time settings (stored in the site database)', keywords: ['environment', 'env', 'variables', 'config', 'nextauth', 'database'] },
    ],
  },

  // Searchable but not in the sidebar (reachable from the top bar or other pages):
  { name: 'Account', href: '/admin/account', iconName: 'FaUser', roles: ['admin', 'editor'], hidden: true, description: 'Your account — email, password, 2FA', keywords: ['account', 'profile', 'password', 'email', 'change password', '2fa', 'mfa', 'two factor', 'me'] },
  { name: 'Two-Factor (MFA)', href: '/admin/mfa-setup', iconName: 'FaShieldAlt', roles: ['admin', 'editor'], hidden: true, description: 'Configure two-factor authentication', keywords: ['mfa', '2fa', 'authentication', 'totp', 'authenticator', 'security'] },
  { name: 'Typography', href: '/admin/typography', iconName: 'FaPalette', roles: ['admin', 'editor'], hidden: true, description: 'Manage fonts and text styles', keywords: ['typography', 'fonts', 'text', 'heading', 'body'] },
];
