/**
 * Schema describing every runtime server-side integration whose credentials
 * live in the secrets table of cms-data/cms.db (managed via /admin/integrations).
 *
 * Adding a new integration: append an entry below, then in the consumer code
 * replace `process.env.X` with `getSecret('X')` from '@adminpanel/lib/env'. No UI or API
 * changes needed — the /admin/integrations page reads this list at runtime.
 */

export type IntegrationFieldType = 'text' | 'secret' | 'longtext';

export interface IntegrationField {
  /** Env-var name; also the key in the secrets table of cms-data/cms.db */
  envVar: string;
  /** Human-readable label rendered in the form */
  label: string;
  /** Optional helper text shown under the input */
  description?: string;
  /** 'secret' fields render as password inputs with an eye toggle */
  type?: IntegrationFieldType;
  /** Placeholder example, e.g. 'smtp.gmail.com' */
  example?: string;
  /** Optional: free-form group name for visually clustering fields within an integration */
  group?: string;
  /**
   * Optional: a regular expression the saved value must match. It stops a wrong
   * value from being saved at all, such as a password a browser autofilled into
   * a token field. `patternHint` is the message shown when it doesn't match.
   */
  pattern?: string;
  patternHint?: string;
  /** Optional: the integration works without this field, so an empty one is not flagged. */
  optional?: boolean;
  /**
   * Optional: the only values this field can take, shown as a choice instead of
   * a typed value. With nothing stored, the choice shows `example` (the default).
   */
  options?: { value: string; label: string }[];
}

export interface Integration {
  id: string;
  name: string;
  /** Sub-heading shown under the integration title */
  description: string;
  /** Optional link to the third-party's dashboard for getting credentials */
  dashboardLink?: string;
  fields: IntegrationField[];
}

export const INTEGRATIONS: Integration[] = [
  {
    id: 'telegram',
    name: 'Telegram bots',
    description: 'Bot tokens + chat IDs for outbound notifications. Create bots via @BotFather, get chat IDs by sending /start to the bot then calling getUpdates.',
    dashboardLink: 'https://core.telegram.org/bots#how-do-i-create-a-bot',
    fields: [
      { envVar: 'TELEGRAM_CONTACT_BOT_TOKEN', label: 'Contact form — bot token', type: 'secret', group: 'Contact form' },
      { envVar: 'TELEGRAM_CONTACT_CHAT_ID', label: 'Contact form — chat ID', type: 'text', group: 'Contact form' },
      { envVar: 'TELEGRAM_FORMS_BOT_TOKEN', label: 'Generic forms — bot token', type: 'secret', group: 'Generic forms' },
      { envVar: 'TELEGRAM_FORMS_CHAT_ID', label: 'Generic forms — chat ID', type: 'text', group: 'Generic forms' },
      { envVar: 'TELEGRAM_RESUME_BOT_TOKEN', label: 'Resume uploads — bot token', type: 'secret', group: 'Resume uploads' },
      { envVar: 'TELEGRAM_RESUME_CHAT_ID', label: 'Resume uploads — chat ID', type: 'text', group: 'Resume uploads' },
      { envVar: 'TELEGRAM_BACKUP_BOT_TOKEN', label: 'Backups — bot token', type: 'secret', group: 'Backups' },
      { envVar: 'TELEGRAM_BACKUP_CHAT_ID', label: 'Backups — chat ID', type: 'text', group: 'Backups' },
      { envVar: 'TELEGRAM_LOGIN_ALERT_BOT_TOKEN', label: 'Login alerts — bot token', type: 'secret', group: 'Login alerts' },
      { envVar: 'TELEGRAM_LOGIN_ALERT_CHAT_ID', label: 'Login alerts — chat ID', type: 'text', group: 'Login alerts' },
    ],
  },
  {
    id: 'smtp',
    name: 'SMTP (outbound email)',
    description: 'Used for transactional email. Use an app-password / dedicated SMTP user, not your main mailbox password.',
    fields: [
      { envVar: 'SMTP_HOST', label: 'Host', type: 'text', example: 'smtp.example.com' },
      { envVar: 'SMTP_PORT', label: 'Port', type: 'text', example: '587' },
      { envVar: 'SMTP_USER', label: 'Username', type: 'text' },
      { envVar: 'SMTP_PASS', label: 'Password / app password', type: 'secret' },
      { envVar: 'SMTP_SECURE', label: 'Use TLS (true/false)', type: 'text', example: 'true', description: 'true for port 465 implicit TLS, false for 587 STARTTLS' },
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Cloud API',
    description: 'Meta-hosted WhatsApp Business API for sending notifications. Create an app at developers.facebook.com.',
    dashboardLink: 'https://developers.facebook.com/apps/',
    fields: [
      { envVar: 'WHATSAPP_TOKEN', label: 'Access token', type: 'secret' },
      { envVar: 'WHATSAPP_PHONE_ID', label: 'Phone number ID', type: 'text' },
      { envVar: 'WHATSAPP_DESTINATION', label: 'Default destination number', type: 'text', example: '+1XXXXXXXXXX' },
    ],
  },
  {
    id: 'recaptcha',
    name: 'Google reCAPTCHA',
    description: 'Server-side secret for verifying reCAPTCHA tokens. Used as a fallback to Turnstile on legacy forms.',
    dashboardLink: 'https://www.google.com/recaptcha/admin',
    fields: [
      { envVar: 'RECAPTCHA_SECRET_KEY', label: 'Secret key', type: 'secret' },
    ],
  },
  {
    id: 'ipinfo',
    name: 'IPinfo (IP geolocation)',
    description: 'Token for the IPinfo.io API — used to enrich contact-form / login alert records with geo data.',
    dashboardLink: 'https://ipinfo.io/account/token',
    fields: [
      { envVar: 'IPINFO_TOKEN', label: 'Token', type: 'secret' },
    ],
  },
  {
    id: 'google-analytics-sa',
    name: 'Google Analytics service account',
    description: 'Private key for the GA Data API service account. Used to render the analytics dashboard. PEM-encoded; preserve newlines.',
    dashboardLink: 'https://console.cloud.google.com/apis/credentials',
    fields: [
      { envVar: 'NEXT_PUBLIC_GA_PROPERTY_ID', label: 'GA4 property ID', type: 'text', example: '123456789', description: 'Numeric GA4 property ID used by the Data API dashboard.' },
      { envVar: 'NEXT_PUBLIC_GA_SERVICE_ACCOUNT_EMAIL', label: 'Service account email', type: 'text', example: 'ga-reader@project.iam.gserviceaccount.com' },
      { envVar: 'GA_PRIVATE_KEY', label: 'Private key (PEM)', type: 'longtext', description: 'Paste the full PEM including BEGIN/END lines. Newlines preserved.' },
    ],
  },
  {
    id: 'aikido',
    name: 'Aikido Security',
    description: 'Code-scanning integration. Tokens configured here power the live issue dashboard at /admin/aikido. IDE token is used by the in-editor scanner; API token by the admin Aikido dashboard.',
    dashboardLink: 'https://app.aikido.dev/settings/api-keys',
    fields: [
      { envVar: 'AIKIDO_API_TOKEN', label: 'API token', type: 'secret' },
      { envVar: 'AIKIDO_IDE_TOKEN', label: 'IDE token', type: 'secret' },
    ],
  },
  {
    id: 'pagespeed',
    name: 'Google PageSpeed Insights',
    description: 'API key for fetching Core Web Vitals on demand from the admin performance page.',
    dashboardLink: 'https://console.cloud.google.com/apis/credentials',
    fields: [
      { envVar: 'GOOGLE_PAGESPEED_API_KEY', label: 'API key', type: 'secret' },
    ],
  },
  {
    id: 'brevo',
    name: 'Brevo (Sendinblue)',
    description: 'Email marketing and transactional email service. Requires an API key (v3) from your Brevo settings.',
    dashboardLink: 'https://app.brevo.com/settings/keys/api',
    fields: [
      { envVar: 'BREVO_API_KEY', label: 'Brevo API Key (v3)', type: 'secret' },
      { envVar: 'BREVO_SENDER_EMAIL', label: 'Sender Email', type: 'text', example: 'admin@example.com', description: 'Sender email, must be a verified sender in your Brevo account.' },
      { envVar: 'BREVO_SENDER_NAME', label: 'Sender Name', type: 'text', example: 'Your Site Name' },
      { envVar: 'BREVO_CONTACT_LIST_ID', label: 'Contact List ID (optional)', type: 'text', example: '2', description: 'Numeric ID of the contact list where form submissions should be added (e.g. newsletter subscribers).' },
    ],
  },
  {
    id: 'hubspot',
    name: 'HubSpot (CRM + tracking code)',
    description: 'Sends every website lead (Admin → Leads) to HubSpot as a contact (Lifecycle Stage "Lead", Lead Status "New") with a note holding each submission. HubSpot no longer lets accounts create private apps (since October 2026); use a Service Key instead: in HubSpot open Settings → Integrations → Service Keys (or Development → Keys → Service Keys), create a key named "Website leads" with the crm.objects.contacts.read and crm.objects.contacts.write scopes, copy the key (it is shown once) and paste it here. A token from an existing private app works too.',
    dashboardLink: 'https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys',
    fields: [
      { envVar: 'HUBSPOT_ACCESS_TOKEN', label: 'Service Key (or private app token)', type: 'secret', example: 'pat-eu1-…', description: 'From HubSpot → Settings → Integrations → Service Keys. Leave empty to keep the HubSpot sync off; leads are still saved in Admin → Leads and sent to Zoho CRM.' },
      { envVar: 'HUBSPOT_PORTAL_ID', label: 'Tracking code: portal (Hub) ID', type: 'text', example: '148773636', description: 'Adds the HubSpot tracking code (the "HubSpot Embed Code") to the public site: page views, forms and chat in your portal. It loads only for visitors who accept Marketing cookies, never on /admin. Leave empty to turn it off. Turn HubSpot\'s own cookie banner off in HubSpot, or visitors see two banners.' },
      { envVar: 'HUBSPOT_REGION', label: 'Tracking code: data region', type: 'text', example: 'eu1', description: 'eu1 for EU portals (script js-eu1.hs-scripts.com), na1 for US portals. Shown in the embed code HubSpot gives you.' },
    ],
  },
  {
    id: 'apollo',
    name: 'Apollo (contact data + email check)',
    description:
      'Checks whether contact emails are real before a campaign. In Apollo open Settings → Integrations → API Keys, create a key and give it access to api/v1/enrich/create, api/v1/webhook_result/show and api/v1/usage_stats/credit_usage_stats (or set it as a master key), then paste it here. Checking emails needs an Apollo plan with unified credits and costs up to 1 credit per address. Saving the key or testing it uses no credits.',
    dashboardLink: 'https://app.apollo.io/#/settings/integrations/api',
    fields: [
      { envVar: 'APOLLO_API_KEY', label: 'API key', type: 'secret', description: 'Apollo shows the key once, when you create it. Used only on the server.' },
    ],
  },
  {
    id: 'neverbounce',
    name: 'NeverBounce (email check)',
    description:
      'Checks whether contact emails can receive mail before a campaign. In NeverBounce open Apps, add a Custom Integration App, copy its API key and paste it here. Each checked address uses 1 credit. Saving the key, testing it and the free list estimate use none.',
    dashboardLink: 'https://app.neverbounce.com/apps',
    fields: [
      { envVar: 'NEVERBOUNCE_API_KEY', label: 'API key', type: 'secret', example: 'private_…', description: 'Used only on the server.' },
    ],
  },
  {
    id: 'zoho-crm',
    name: 'Zoho CRM',
    description:
      'Sends website leads to Zoho CRM as Leads (matched on email, so a repeat visitor updates the same lead) with a note holding each submission. In api-console.zoho.com, add a "Server-based Application" client, paste the redirect URI shown below as its Authorized Redirect URI, save its client ID and secret here, then press Connect with Zoho.',
    dashboardLink: 'https://api-console.zoho.com/',
    fields: [
      {
        envVar: 'ZOHO_DATA_CENTER',
        label: 'Data center',
        example: 'com',
        optional: true,
        description: 'Where your Zoho account lives: the domain you sign in at (crm.zoho.eu means Europe).',
        options: [
          { value: 'com', label: 'United States (zoho.com)' },
          { value: 'eu', label: 'Europe (zoho.eu)' },
          { value: 'in', label: 'India (zoho.in)' },
          { value: 'com.au', label: 'Australia (zoho.com.au)' },
          { value: 'jp', label: 'Japan (zoho.jp)' },
          { value: 'ca', label: 'Canada (zohocloud.ca)' },
          { value: 'sa', label: 'Saudi Arabia (zoho.sa)' },
          { value: 'com.cn', label: 'China (zoho.com.cn)' },
        ],
      },
      { envVar: 'ZOHO_CLIENT_ID', label: 'Client ID', type: 'text', example: '1000.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', pattern: '^1000\\.[A-Z0-9]+$', patternHint: 'A Zoho client ID starts with 1000.' },
      { envVar: 'ZOHO_CLIENT_SECRET', label: 'Client secret', type: 'secret', pattern: '^[A-Za-z0-9]{20,}$', patternHint: 'Paste the client secret from the Zoho API console (letters and digits only).' },
    ],
  },
  {
    id: 'buffer-social',
    name: 'Social Autopilot (Buffer + AI)',
    description:
      'Powers /admin/buffer: AI-written social posts with illustrations, published to your Buffer channels after an email approval. Create the Buffer key at publish.buffer.com/settings/api → Personal Access → + New Key, with the postsWrite, postsRead and accountRead permissions and a 1-year expiry (renew it before it expires). Text can come from any provider below; illustrations from OpenAI or Gemini. Use Test to check the key and see your channels.',
    dashboardLink: 'https://publish.buffer.com/settings/api',
    fields: [
      { envVar: 'BUFFER_ACCESS_TOKEN', label: 'Buffer API key', type: 'secret', group: 'Buffer', description: 'Personal key from publish.buffer.com/settings/api (needs postsWrite, postsRead, accountRead). Sent as a Bearer token to api.buffer.com.' },
      { envVar: 'ANTHROPIC_API_KEY', label: 'Anthropic (Claude) API key', type: 'secret', group: 'AI model providers', description: 'Writes the post text. console.anthropic.com → API Keys.' },
      { envVar: 'OPENAI_API_KEY', label: 'OpenAI API key', type: 'secret', group: 'AI model providers', description: 'Text (gpt-*) and illustrations (gpt-image-1). platform.openai.com/api-keys.' },
      { envVar: 'OPENROUTER_API_KEY', label: 'OpenRouter API key', type: 'secret', group: 'AI model providers', description: 'Text via many models behind one key. openrouter.ai/keys.' },
      { envVar: 'QWEN_API_KEY', label: 'Qwen (Alibaba DashScope) API key', type: 'secret', group: 'AI model providers', description: 'Text via DashScope OpenAI-compatible mode. bailian.console.alibabacloud.com.' },
      { envVar: 'GEMINI_API_KEY', label: 'Google Gemini API key', type: 'secret', group: 'AI model providers', description: 'Illustrations (Imagen/Gemini) and text. aistudio.google.com/apikey. Image generation needs a Google project with billing on.' },
    ],
  },
  {
    id: 'ai-visibility',
    name: 'AI Visibility',
    description:
      'Powers /admin/ai-visibility: a weekly check of how often ChatGPT, Gemini, Claude and Perplexity name RHC Solutions. It uses the OpenAI, Gemini and Anthropic keys under Social Autopilot above, plus the Perplexity key here. Each assistant with a key is checked; the others are skipped.',
    dashboardLink: 'https://www.perplexity.ai/account/api/keys',
    fields: [
      { envVar: 'PERPLEXITY_API_KEY', label: 'Perplexity API key', type: 'secret', description: 'perplexity.ai → Settings → API → Generate key. Billed per request on the Sonar API.' },
    ],
  },
  {
    id: 'github',
    name: 'GitHub (updates & rollbacks)',
    description:
      'The site\'s code repository. Used by Updates & rollbacks (/admin/updates) to list versions, pull the latest code and push rollbacks. Sign in with GitHub below; the repository and its branches are then read from GitHub, nothing is typed in. An access token is optional and, when set, is used first.',
    dashboardLink: 'https://github.com/settings/personal-access-tokens/new',
    fields: [
      {
        envVar: 'GITHUB_TOKEN', label: 'Access token', type: 'secret', optional: true,
        group: 'Access token (optional, instead of the web sign-in)',
        description: 'A fine-grained token limited to this repository, with Contents: Read and write and Metadata: Read (github.com → Settings → Developer settings → Fine-grained tokens).',
        pattern: '^(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})$',
        patternHint: 'this is not a GitHub token (they start with github_pat_ or ghp_). Nothing was saved.',
      },
    ],
  },
  {
    id: 'stripe',
    name: 'Stripe (payments)',
    description: 'Card payments. For the Store and Gift Cards, add the webhook endpoint /api/store/webhook in your Stripe dashboard and paste its signing secret here; with no keys set, the store runs in demo mode (orders auto-confirm). A feature that sets up its own endpoint says so on its own page and fills the signing secret in by itself: leave it empty for that. Test shows whether the key is Test or Live and what it is allowed to do.',
    dashboardLink: 'https://dashboard.stripe.com/apikeys',
    fields: [
      { envVar: 'STRIPE_SECRET_KEY', label: 'Secret key', type: 'secret', example: 'sk_live_…' },
      { envVar: 'STRIPE_PUBLISHABLE_KEY', label: 'Publishable key', type: 'text', example: 'pk_live_…' },
      { envVar: 'STRIPE_WEBHOOK_SECRET', label: 'Webhook signing secret', type: 'secret', example: 'whsec_…' },
    ],
  },
  {
    id: 'google-translate',
    name: 'Google Translate (multi-language)',
    description: 'API key for the Google Cloud Translation API. Powers the Languages module — machine-translates UI/content into your enabled locales (results are cached). Leave blank to keep content single-language.',
    dashboardLink: 'https://console.cloud.google.com/apis/credentials',
    fields: [
      { envVar: 'GOOGLE_TRANSLATE_API_KEY', label: 'API key', type: 'secret' },
    ],
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar (booking sync)',
    description: 'Optional: mirror confirmed appointments to a Google Calendar. Create an OAuth client, authorize the Calendar scope once, and paste the refresh token here. Leave blank to disable sync.',
    dashboardLink: 'https://console.cloud.google.com/apis/credentials',
    fields: [
      { envVar: 'GOOGLE_CALENDAR_CLIENT_ID', label: 'OAuth client ID', type: 'text' },
      { envVar: 'GOOGLE_CALENDAR_CLIENT_SECRET', label: 'OAuth client secret', type: 'secret' },
      { envVar: 'GOOGLE_CALENDAR_REFRESH_TOKEN', label: 'Refresh token', type: 'secret' },
      { envVar: 'GOOGLE_CALENDAR_ID', label: 'Calendar ID', type: 'text', example: 'primary', description: 'Defaults to "primary".' },
    ],
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    description: 'API token + account ID for DNS automation and cache purge (the token needs Zone:DNS:Edit and Cache Purge). The public Zone ID is build-time — set it under Settings → Advanced (Environment).',
    dashboardLink: 'https://dash.cloudflare.com/profile/api-tokens',
    fields: [
      { envVar: 'CLOUDFLARE_API_TOKEN', label: 'API token', type: 'secret' },
      { envVar: 'CLOUDFLARE_ACCOUNT_ID', label: 'Account ID', type: 'text' },
    ],
  },
  {
    id: 'misc',
    name: 'Miscellaneous',
    description: 'Other server-side values that aren\'t tied to a specific third-party.',
    fields: [
      { envVar: 'ADMIN_EMAIL', label: 'Admin contact email', type: 'text', description: 'Destination for admin notifications.' },
      { envVar: 'CONTACT_EMAIL', label: 'Contact form destination email', type: 'text' },
    ],
  },
];

/** Every env-var name listed across all integrations — used as the allow-list
 *  by the save endpoint so a stray field name in the request body can't
 *  poison the secrets table. */
export const MANAGED_SECRET_KEYS: ReadonlySet<string> = new Set(
  INTEGRATIONS.flatMap((i) => i.fields.map((f) => f.envVar)),
);

/** Catalog field by key, for per-field checks on save. */
export const INTEGRATION_FIELDS: ReadonlyMap<string, IntegrationField> = new Map(
  INTEGRATIONS.flatMap((i) => i.fields.map((f) => [f.envVar, f] as const)),
);
