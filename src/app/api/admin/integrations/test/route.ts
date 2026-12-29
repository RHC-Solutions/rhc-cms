import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import nodemailer from 'nodemailer';
import { getSecret } from '@adminpanel/lib/env';
import { BRANCH_RE, DEFAULT_BRANCH, checkoutRepo, getGitHubLoginStatus, ghApi } from '@adminpanel/lib/github-login';
import { getZohoStatus, zohoCrm } from '@adminpanel/lib/zoho-crm';

interface Check {
  name: string;
  ok: boolean;
  message: string;
}

interface TestResult {
  ok: boolean;
  summary: string;
  checks: Check[];
}

const TIMEOUT = 10_000;

const checkAdmin = async (request: NextRequest) => {
  const token = await getToken({ req: request as any, secret: process.env.NEXTAUTH_SECRET });
  const role = (token as any)?.role;
  if (role !== 'admin') {
    return {
      authorized: false,
      response: NextResponse.json({ error: 'Unauthorized: admin role required' }, { status: 403 }),
    };
  }
  return { authorized: true as const };
};

const ok = (name: string, message: string): Check => ({ name, ok: true, message });
const fail = (name: string, message: string): Check => ({ name, ok: false, message });

async function testTelegram(): Promise<TestResult> {
  const groups: { name: string; tokenKey: string; chatKey: string }[] = [
    { name: 'Contact form', tokenKey: 'TELEGRAM_CONTACT_BOT_TOKEN', chatKey: 'TELEGRAM_CONTACT_CHAT_ID' },
    { name: 'Generic forms', tokenKey: 'TELEGRAM_FORMS_BOT_TOKEN', chatKey: 'TELEGRAM_FORMS_CHAT_ID' },
    { name: 'Resume uploads', tokenKey: 'TELEGRAM_RESUME_BOT_TOKEN', chatKey: 'TELEGRAM_RESUME_CHAT_ID' },
    { name: 'Backups', tokenKey: 'TELEGRAM_BACKUP_BOT_TOKEN', chatKey: 'TELEGRAM_BACKUP_CHAT_ID' },
    { name: 'Login alerts', tokenKey: 'TELEGRAM_LOGIN_ALERT_BOT_TOKEN', chatKey: 'TELEGRAM_LOGIN_ALERT_CHAT_ID' },
  ];

  const checks: Check[] = [];
  for (const g of groups) {
    const tok = getSecret(g.tokenKey);
    const chat = getSecret(g.chatKey);
    if (!tok || !chat) {
      checks.push(fail(g.name, 'Bot token or chat ID not set — skipped'));
      continue;
    }
    try {
      const meRes = await fetch(`https://api.telegram.org/bot${tok}/getMe`, {
        signal: AbortSignal.timeout(TIMEOUT),
      });
      const me = await meRes.json();
      if (!meRes.ok || !me.ok) {
        checks.push(fail(g.name, `Bot token rejected: ${me.description || meRes.statusText}`));
        continue;
      }
      const sendRes = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT),
        body: JSON.stringify({
          chat_id: chat,
          text: `✅ Test from RHC admin — ${g.name} channel reachable (bot @${me.result?.username || 'unknown'})`,
        }),
      });
      const sendData = await sendRes.json();
      if (!sendRes.ok || !sendData.ok) {
        checks.push(fail(g.name, `Bot OK, chat unreachable: ${sendData.description || sendRes.statusText}`));
        continue;
      }
      checks.push(ok(g.name, `Sent test message via @${me.result?.username}`));
    } catch (e: any) {
      checks.push(fail(g.name, e?.message || 'Request failed'));
    }
  }

  const configured = checks.filter((c) => c.message !== 'Bot token or chat ID not set — skipped');
  const passed = configured.filter((c) => c.ok).length;
  return {
    ok: configured.length > 0 && passed === configured.length,
    summary: configured.length === 0
      ? 'No Telegram channels configured'
      : `${passed}/${configured.length} channels reachable`,
    checks,
  };
}

async function testSmtp(): Promise<TestResult> {
  const host = getSecret('SMTP_HOST');
  const port = parseInt(getSecret('SMTP_PORT') || '587');
  const user = getSecret('SMTP_USER');
  const pass = getSecret('SMTP_PASS');
  const secure = getSecret('SMTP_SECURE') === 'true';
  const adminEmail = getSecret('ADMIN_EMAIL') || 'admin@example.com';

  if (!host) {
    return { ok: false, summary: 'SMTP_HOST not set', checks: [fail('Connection', 'Host not configured')] };
  }
  if (user === 'your-email@example.com' || pass === 'your-password') {
    return {
      ok: false,
      summary: 'Placeholder SMTP credentials detected',
      checks: [fail('Credentials', 'SMTP_USER / SMTP_PASS are placeholders — replace with real values')],
    };
  }

  // Sanity-check the port/secure combo upfront — surfaces the most common
  // misconfiguration before nodemailer dies with an opaque OpenSSL error.
  const portSecureHint = (() => {
    if (port === 587 && secure) {
      return 'Port 587 uses STARTTLS — set SMTP_SECURE=false (or change port to 465 to keep implicit TLS).';
    }
    if (port === 465 && !secure) {
      return 'Port 465 uses implicit TLS — set SMTP_SECURE=true (or change port to 587 for STARTTLS).';
    }
    if (port === 25 && secure) {
      return 'Port 25 is plaintext/STARTTLS — set SMTP_SECURE=false.';
    }
    return null;
  })();

  const decorate = (raw: string) => {
    if (!portSecureHint) return raw;
    if (/wrong version number|SSL routines|tls_validate_record_header|EPROTO/i.test(raw)) {
      return `${raw} — likely cause: ${portSecureHint}`;
    }
    return raw;
  };

  const checks: Check[] = [];
  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user ? { user, pass } : undefined,
      connectionTimeout: TIMEOUT,
      socketTimeout: TIMEOUT,
      requireTLS: !secure && port !== 25, // upgrade on 587 etc.
    });
    await transporter.verify();
    checks.push(ok('Connection', `Connected to ${host}:${port} (${secure ? 'implicit TLS' : 'STARTTLS'})`));

    const info = await transporter.sendMail({
      from: getSecret('SMTP_FROM') || adminEmail,
      to: adminEmail,
      subject: 'RHC admin — SMTP test',
      text: `SMTP integration test from /admin/integrations at ${new Date().toISOString()}`,
    });
    checks.push(ok('Send mail', `Delivered to ${adminEmail} (id: ${info.messageId || '—'})`));
  } catch (e: any) {
    checks.push(fail(checks.length === 0 ? 'Connection' : 'Send mail', decorate(e?.message || 'Failed')));
  }

  if (portSecureHint && checks.some((c) => !c.ok)) {
    checks.push(fail('Suggestion', portSecureHint));
  }

  return {
    ok: checks.every((c) => c.ok),
    summary: checks.every((c) => c.ok) ? `Test email sent to ${adminEmail}` : 'SMTP test failed',
    checks,
  };
}

async function testWhatsApp(): Promise<TestResult> {
  const token = getSecret('WHATSAPP_TOKEN');
  const phoneId = getSecret('WHATSAPP_PHONE_ID');
  if (!token || !phoneId) {
    return {
      ok: false,
      summary: 'WhatsApp not configured',
      checks: [fail('Credentials', 'WHATSAPP_TOKEN and WHATSAPP_PHONE_ID are required')],
    };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${phoneId}?fields=id,verified_name,display_phone_number`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        summary: 'WhatsApp API rejected credentials',
        checks: [fail('Auth', data?.error?.message || `HTTP ${res.status}`)],
      };
    }
    return {
      ok: true,
      summary: `Connected to ${data.verified_name || data.display_phone_number || phoneId}`,
      checks: [ok('Auth', `Phone ID ${data.id} — ${data.verified_name || data.display_phone_number || 'unverified name'}`)],
    };
  } catch (e: any) {
    return { ok: false, summary: 'WhatsApp test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testRecaptcha(): Promise<TestResult> {
  const secret = getSecret('RECAPTCHA_SECRET_KEY');
  if (!secret) {
    return {
      ok: false,
      summary: 'Not configured',
      checks: [fail('Secret', 'RECAPTCHA_SECRET_KEY not set')],
    };
  }
  try {
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `secret=${encodeURIComponent(secret)}&response=test`,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = await res.json();
    if (data['error-codes']?.includes('invalid-input-secret')) {
      return {
        ok: false,
        summary: 'reCAPTCHA secret rejected',
        checks: [fail('Secret', 'Google reports invalid-input-secret — re-check the secret key')],
      };
    }
    return {
      ok: true,
      summary: 'reCAPTCHA secret accepted by Google',
      checks: [ok('Secret', 'Secret accepted (test token expectedly rejected as invalid-input-response)')],
    };
  } catch (e: any) {
    return { ok: false, summary: 'reCAPTCHA test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testIpinfo(): Promise<TestResult> {
  const token = getSecret('IPINFO_TOKEN');
  if (!token) {
    return { ok: false, summary: 'Not configured', checks: [fail('Token', 'IPINFO_TOKEN not set')] };
  }
  try {
    const res = await fetch(`https://ipinfo.io/8.8.8.8/json?token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = await res.json();
    if (!res.ok || data?.status === 401) {
      return {
        ok: false,
        summary: 'IPinfo token rejected',
        checks: [fail('Token', data?.error?.message || `HTTP ${res.status}`)],
      };
    }
    return {
      ok: true,
      summary: `Lookup OK — 8.8.8.8 → ${data.country || '??'} (${data.org || 'unknown org'})`,
      checks: [ok('Lookup', `${data.ip} → ${data.city || ''} ${data.country || ''} (${data.org || ''})`.trim())],
    };
  } catch (e: any) {
    return { ok: false, summary: 'IPinfo test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testGoogleAnalyticsSA(): Promise<TestResult> {
  const email = getSecret('NEXT_PUBLIC_GA_SERVICE_ACCOUNT_EMAIL');
  let privateKey = getSecret('GA_PRIVATE_KEY');
  const propertyId = getSecret('NEXT_PUBLIC_GA_PROPERTY_ID');

  if (!email || !privateKey) {
    return {
      ok: false,
      summary: 'Service account credentials missing',
      checks: [fail('Credentials', 'Service account email and/or private key not set')],
    };
  }
  if (privateKey.includes('\\n')) privateKey = privateKey.replace(/\\n/g, '\n');

  const checks: Check[] = [];

  let accessToken = '';
  try {
    const crypto = await import('crypto');
    const header = { alg: 'RS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: email,
      scope: 'https://www.googleapis.com/auth/analytics.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    };
    const b64 = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const message = `${b64(header)}.${b64(payload)}`;
    const key = crypto.createPrivateKey({ key: privateKey, format: 'pem' });
    const signature = crypto.createSign('RSA-SHA256').update(message).sign(key)
      .toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const jwt = `${message}.${signature}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      return {
        ok: false,
        summary: 'OAuth token exchange failed',
        checks: [fail('JWT exchange', data?.error_description || data?.error || `HTTP ${res.status}`)],
      };
    }
    accessToken = data.access_token;
    checks.push(ok('JWT exchange', 'Service account signed in successfully'));
  } catch (e: any) {
    return {
      ok: false,
      summary: 'JWT signing failed',
      checks: [fail('JWT signing', e?.message || 'Invalid private key')],
    };
  }

  if (propertyId) {
    try {
      const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(TIMEOUT),
        body: JSON.stringify({
          dateRanges: [{ startDate: 'yesterday', endDate: 'today' }],
          metrics: [{ name: 'activeUsers' }],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        checks.push(fail('GA4 Data API', data?.error?.message || `HTTP ${res.status}`));
      } else {
        const users = data?.rows?.[0]?.metricValues?.[0]?.value || '0';
        checks.push(ok('GA4 Data API', `Property ${propertyId} returned ${users} active users (yesterday→today)`));
      }
    } catch (e: any) {
      checks.push(fail('GA4 Data API', e?.message || 'Failed'));
    }
  } else {
    checks.push(fail('GA4 Data API', 'NEXT_PUBLIC_GA_PROPERTY_ID not set — token works but no property to query'));
  }

  return {
    ok: checks.every((c) => c.ok),
    summary: checks.every((c) => c.ok) ? 'GA4 service account works end-to-end' : 'Token works but data API call failed',
    checks,
  };
}

async function testAikido(): Promise<TestResult> {
  const apiToken = getSecret('AIKIDO_API_TOKEN');
  if (!apiToken) {
    return { ok: false, summary: 'Not configured', checks: [fail('Token', 'AIKIDO_API_TOKEN not set')] };
  }
  try {
    const res = await fetch('https://app.aikido.dev/api/public/v1/open-issues?per_page=1', {
      headers: { Authorization: `Bearer ${apiToken}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        summary: 'Aikido rejected token',
        checks: [fail('Auth', `HTTP ${res.status} — token invalid or lacks API scope`)],
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        summary: 'Aikido API error',
        checks: [fail('API', `HTTP ${res.status} ${res.statusText}`)],
      };
    }
    return { ok: true, summary: 'Aikido API token accepted', checks: [ok('Auth', 'Token accepted by Aikido')] };
  } catch (e: any) {
    return { ok: false, summary: 'Aikido test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testPageSpeed(): Promise<TestResult> {
  const key = getSecret('GOOGLE_PAGESPEED_API_KEY');
  if (!key) {
    return { ok: false, summary: 'Not configured', checks: [fail('Key', 'GOOGLE_PAGESPEED_API_KEY not set')] };
  }
  try {
    const res = await fetch(
      `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=https://example.com&strategy=mobile&category=performance&key=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(TIMEOUT) }
    );
    const data = await res.json();
    if (res.status === 429 || data?.error?.message?.includes('Quota exceeded')) {
      return {
        ok: false,
        summary: 'Key valid but quota exceeded',
        checks: [fail('Quota', 'Daily quota exhausted — key works, retry after UTC midnight')],
      };
    }
    if (res.status === 400 && /API key not valid/i.test(data?.error?.message || '')) {
      return { ok: false, summary: 'API key invalid', checks: [fail('Auth', data.error.message)] };
    }
    if (!res.ok) {
      return { ok: false, summary: 'PageSpeed API error', checks: [fail('API', data?.error?.message || `HTTP ${res.status}`)] };
    }
    const perf = Math.round((data?.lighthouseResult?.categories?.performance?.score || 0) * 100);
    return {
      ok: true,
      summary: `Key works — example.com performance ${perf}/100`,
      checks: [ok('API', `Lighthouse ran successfully, performance=${perf}`)],
    };
  } catch (e: any) {
    return { ok: false, summary: 'PageSpeed test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testBrevo(): Promise<TestResult> {
  const apiKey = getSecret('BREVO_API_KEY');
  if (!apiKey) {
    return { ok: false, summary: 'Not configured', checks: [fail('Key', 'BREVO_API_KEY not set')] };
  }
  try {
    const res = await fetch('https://api.brevo.com/v3/account', {
      headers: { 'api-key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        summary: 'Brevo rejected key',
        checks: [fail('Auth', data?.message || `HTTP ${res.status}`)],
      };
    }
    const plan = data?.plan?.[0]?.type || 'unknown plan';
    return {
      ok: true,
      summary: `Connected to ${data.email || 'Brevo account'} (${plan})`,
      checks: [ok('Account', `${data.firstName || ''} ${data.lastName || ''} <${data.email}> — ${plan}`.trim())],
    };
  } catch (e: any) {
    return { ok: false, summary: 'Brevo test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testHubSpot(): Promise<TestResult> {
  const token = getSecret('HUBSPOT_ACCESS_TOKEN');
  if (!token) {
    return { ok: false, summary: 'No Service Key saved yet', checks: [fail('Service Key', 'Create one in HubSpot → Settings → Integrations → Service Keys (scopes crm.objects.contacts.read + write), paste it above and save')] };
  }
  try {
    const res = await fetch('https://api.hubapi.com/crm/v3/objects/contacts?limit=1', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        summary: res.status === 403 ? 'Token is missing the contacts scopes' : 'HubSpot rejected token',
        checks: [fail('Auth', data?.message || `HTTP ${res.status}`)],
      };
    }
    return {
      ok: true,
      summary: 'Connected to HubSpot',
      checks: [ok('Contacts', 'The token can read contacts')],
    };
  } catch (e: any) {
    return { ok: false, summary: 'HubSpot test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

/** Uses only Apollo's free endpoints: key check and credit balance. */
async function testApollo(): Promise<TestResult> {
  const key = getSecret('APOLLO_API_KEY');
  if (!key) {
    return { ok: false, summary: 'No API key saved yet', checks: [fail('API key', 'Create one in Apollo → Settings → Integrations → API Keys, paste it above and save')] };
  }
  const call = async (method: string, path: string) => {
    const res = await fetch(`https://api.apollo.io/api/v1/${path}`, {
      method,
      headers: { 'X-Api-Key': key, Accept: 'application/json', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return { res, data: await res.json().catch(() => ({})) as any };
  };
  try {
    const health = await call('GET', 'auth/health');
    if (!health.res.ok || health.data?.is_logged_in === false) {
      return { ok: false, summary: 'Apollo rejected the key', checks: [fail('API key', health.data?.error_details?.message || (health.res.ok ? 'This API key is not valid' : `HTTP ${health.res.status}`))] };
    }
    const checks: Check[] = [ok('API key', 'Accepted by Apollo')];
    const credits = await call('POST', 'usage_stats/credit_usage_stats');
    const lead = credits.data?.credit_usage_stats?.lead_credit;
    if (credits.res.ok && lead) {
      checks.push(lead.left_over > 0
        ? ok('Credits', `${lead.left_over} of ${lead.limit} left in this billing cycle`)
        : fail('Credits', `None left (${lead.consumed} of ${lead.limit} used)`));
    } else {
      checks.push(fail('Credits', credits.res.status === 403 ? 'The key cannot read the credit balance: give it api/v1/usage_stats/credit_usage_stats' : `HTTP ${credits.res.status}`));
    }
    const allOk = checks.every((c) => c.ok);
    return { ok: allOk, summary: allOk ? 'Connected to Apollo' : 'Connected, but see below', checks };
  } catch (e: any) {
    return { ok: false, summary: 'Apollo test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

/** Reads the account's credit balance, which uses no credits. */
async function testNeverBounce(): Promise<TestResult> {
  const key = getSecret('NEVERBOUNCE_API_KEY');
  if (!key) {
    return { ok: false, summary: 'No API key saved yet', checks: [fail('API key', 'In NeverBounce open Apps, add a Custom Integration App, paste its API key above and save')] };
  }
  try {
    // The key goes in the body, not the URL. Errors come back as HTTP 200 with a
    // status, and their message repeats the key, so it is never shown.
    const res = await fetch('https://api.neverbounce.com/v4.2/account/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ key }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data: any = await res.json().catch(() => ({}));
    if (data?.status !== 'success') {
      const why = data?.status === 'auth_failure' ? 'This API key is not valid' : `NeverBounce answered ${data?.status || `HTTP ${res.status}`}`;
      return { ok: false, summary: 'NeverBounce did not accept the request', checks: [fail('API key', why)] };
    }
    const c = data.credits_info || {};
    const left = Number(c.paid_credits_remaining || 0) + Number(c.free_credits_remaining || 0);
    const checks: Check[] = [
      ok('API key', 'Accepted by NeverBounce'),
      left > 0 ? ok('Credits', `${left.toLocaleString('en-US')} left`) : fail('Credits', 'None left. The free list estimate still works; checking addresses needs credits'),
    ];
    const allOk = checks.every((x) => x.ok);
    return { ok: allOk, summary: allOk ? 'Connected to NeverBounce' : 'Connected, but see below', checks };
  } catch (e: any) {
    return { ok: false, summary: 'NeverBounce test failed', checks: [fail('Network', e?.message || 'Failed')] };
  }
}

async function testBuffer(): Promise<TestResult> {
  const token = getSecret('BUFFER_ACCESS_TOKEN');
  const aiKeys = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'QWEN_API_KEY', 'GEMINI_API_KEY'].filter((k) => getSecret(k));
  const aiCheck = aiKeys.length
    ? ok('AI keys', `Set: ${aiKeys.join(', ')}`)
    : fail('AI keys', 'No AI provider key set: add one so posts can be written');
  if (!token) {
    return { ok: false, summary: 'Not configured', checks: [fail('Buffer key', 'BUFFER_ACCESS_TOKEN not set'), aiCheck] };
  }
  const gql = async (query: string, variables?: Record<string, unknown>) => {
    const res = await fetch('https://api.buffer.com', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = await res.json().catch(() => ({}));
    const err = data?.errors?.[0]?.message || (!res.ok ? data?.message || `HTTP ${res.status}` : '');
    if (err) throw new Error(err);
    return data.data;
  };
  try {
    const acct = await gql('query { account { email organizations { id name } } }');
    const org = acct?.account?.organizations?.[0];
    if (!org) return { ok: false, summary: 'No Buffer organization on this account', checks: [fail('Account', 'No organization found'), aiCheck] };
    const ch = await gql('query ($input: ChannelsInput!) { channels(input: $input) { name service isDisconnected } }', { input: { organizationId: org.id } });
    const channels: { name: string; service: string; isDisconnected?: boolean }[] = ch?.channels || [];
    const down = channels.filter((c) => c.isDisconnected);
    const checks: Check[] = [
      ok('Account', `${acct.account.email} — organization "${org.name}"`),
      channels.length
        ? ok('Channels', channels.map((c) => `${c.service}: ${c.name}${c.isDisconnected ? ' (disconnected)' : ''}`).join(', '))
        : fail('Channels', 'No channels connected in Buffer yet'),
      ...(down.length ? [fail('Reconnect', `Reconnect in Buffer: ${down.map((c) => `${c.service} ${c.name}`).join(', ')}`)] : []),
      aiCheck,
    ];
    return {
      ok: channels.length > 0 && aiKeys.length > 0,
      summary: `Connected to Buffer as ${acct.account.email} — ${channels.length} channel(s)${down.length ? `, ${down.length} disconnected` : ''}`,
      checks,
    };
  } catch (e: any) {
    const msg = e?.message || 'Failed';
    return {
      ok: false,
      summary: /unauthori|forbidden|401|403|permission/i.test(msg) ? 'Buffer rejected the key (check its permissions and expiry)' : 'Buffer test failed',
      checks: [fail('Buffer', msg), aiCheck],
    };
  }
}

/**
 * Stripe: is the saved key real, is it Test or Live, and may it do what card
 * payment needs? Nothing is created: the two "create" checks send a request
 * Stripe must reject as invalid, and only look at whether the key was turned
 * away for lack of rights (403) first.
 */
async function testStripe(): Promise<TestResult> {
  const key = getSecret('STRIPE_SECRET_KEY').trim();
  const pub = getSecret('STRIPE_PUBLISHABLE_KEY').trim();
  const whsec = getSecret('STRIPE_WEBHOOK_SECRET').trim();
  if (!key) return { ok: false, summary: 'Stripe is not set up', checks: [fail('Secret key', 'Add the secret key.')] };

  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(key);
  if (!m) {
    const what = /^pk_/.test(key)
      ? 'This is a publishable key (pk_…). The secret key starts with sk_ or rk_.'
      : /^whsec_/.test(key)
        ? 'This is a webhook signing secret (whsec_…). The secret key starts with sk_ or rk_.'
        : 'This does not look like a Stripe secret key. It starts with sk_test_, sk_live_, rk_test_ or rk_live_.';
    return { ok: false, summary: 'That is not a Stripe secret key', checks: [fail('Secret key', what)] };
  }
  const restricted = m[1] === 'rk';
  const live = m[2] === 'live';
  const modeName = live ? 'Live' : 'Test';

  // A key never appears in what we show.
  const masked = (t: string) => String(t || '').replace(/\b(sk|rk|pk|whsec)_[A-Za-z0-9_*]+/g, '<key>');
  const call = async (method: 'GET' | 'POST', path: string, form?: Record<string, string>) => {
    const res = await fetch(`https://api.stripe.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const data: any = await res.json().catch(() => ({}));
    return { status: res.status, data, message: masked(String(data?.error?.message || `HTTP ${res.status}`)) };
  };

  const checks: Check[] = [ok('Mode', live ? 'Live: every payment is a real charge' : 'Test: no real charges')];
  try {
    const [readPay, makePay, readHooks, makeHooks] = await Promise.all([
      call('GET', '/checkout/sessions?limit=1'),
      // Invalid on purpose (no such mode, nothing to sell): Stripe cannot create anything from it.
      call('POST', '/checkout/sessions', { mode: 'connection_test_creates_nothing' }),
      call('GET', '/webhook_endpoints?limit=100'),
      // Invalid on purpose (not an address, no events).
      call('POST', '/webhook_endpoints', { url: 'connection-test-creates-nothing' }),
    ]);

    if ([readPay, makePay, readHooks, makeHooks].some((r) => r.status === 401)) {
      return {
        ok: false,
        summary: 'Stripe did not accept the key',
        checks: [...checks, fail('Secret key', 'Stripe does not know this key. It may have been deleted or rolled, or copied incompletely. Create a new one and save it.')],
      };
    }
    // Only an answer about the request itself shows that Stripe knows the key.
    if (![readPay, makePay, readHooks, makeHooks].some((r) => [200, 400, 403].includes(r.status))) {
      return { ok: false, summary: 'Stripe did not answer the test', checks: [...checks, fail('Stripe', `${readPay.message}. Try again in a minute.`)] };
    }
    checks.push(ok('Secret key', restricted ? 'Accepted. Restricted key: it can do only what was allowed when it was made' : 'Accepted. Standard key: full access to the account'));

    // A deliberately invalid request: 403 = the key lacks the right, 400 = Stripe got as far as reading it.
    const probe = (r: { status: number; message: string }, name: string, right: string, without: string): Check => {
      if (r.status === 403) return fail(name, `Not allowed. Give the key "${right}" in Stripe. ${without}`);
      if (r.status === 400) return ok(name, 'Not refused (checked with a request that creates nothing)');
      return fail(name, `Could not tell: ${r.message}`);
    };

    const canCharge = probe(makePay, 'Take payments', 'Checkout Sessions: Write', 'Without it no payment page can be opened.');
    checks.push(canCharge);

    checks.push(
      readPay.status === 200
        ? ok('See payments', 'Allowed')
        : readPay.status === 403
          ? fail('See payments', 'Not allowed. Give the key "Checkout Sessions: Read" in Stripe.')
          : fail('See payments', `Could not tell: ${readPay.message}`),
    );

    if (readHooks.status === 200) {
      const hosts = (Array.isArray(readHooks.data?.data) ? readHooks.data.data : [])
        .map((w: any) => { try { return new URL(String(w?.url)).host; } catch { return ''; } })
        .filter(Boolean);
      checks.push(ok('See webhook endpoints', hosts.length ? `${hosts.length} on the account: ${[...new Set(hosts)].join(', ')}` : 'None on the account yet'));
    } else {
      checks.push(fail('See webhook endpoints', readHooks.status === 403 ? 'Not allowed. Only needed for automatic set-up: give the key "Webhook Endpoints: Read", or add the endpoint by hand in Stripe.' : `Could not tell: ${readHooks.message}`));
    }
    checks.push(probe(makeHooks, 'Add webhook endpoints', 'Webhook Endpoints: Write', 'Only needed for automatic set-up: without it, add the endpoint by hand in Stripe.'));

    if (pub) {
      const pm = /^pk_(test|live)_/.exec(pub);
      if (!pm) checks.push(fail('Publishable key', 'This is not a publishable key. It starts with pk_test_ or pk_live_.'));
      else if ((pm[1] === 'live') !== live) checks.push(fail('Publishable key', `This is a ${pm[1] === 'live' ? 'Live' : 'Test'} key, but the secret key is ${modeName}. Use two keys from the same mode.`));
      else checks.push(ok('Publishable key', `Matches (${modeName})`));
    }
    checks.push(
      !whsec
        ? fail('Webhook signing secret', 'Not set yet. Until it is, the site is not told when a payment succeeds.')
        : /^whsec_/.test(whsec)
          ? ok('Webhook signing secret', 'Set')
          : fail('Webhook signing secret', 'This is not a signing secret. It starts with whsec_.'),
    );

    const notes = checks.some((c) => !c.ok);
    if (!canCharge.ok) {
      return { ok: false, summary: makePay.status === 403 ? `Stripe key works (${modeName}), but it cannot take payments` : 'Stripe test could not finish. Try again in a minute', checks };
    }
    return { ok: true, summary: `Stripe connected (${modeName}${restricted ? ', restricted key' : ''})${notes ? '. See the notes below' : ''}`, checks };
  } catch (e: any) {
    return { ok: false, summary: 'Stripe test failed', checks: [...checks, fail('Network', masked(e?.message || 'Failed'))] };
  }
}

async function testGitHub(): Promise<TestResult> {
  const token = getSecret('GITHUB_TOKEN');
  // The repository is the server checkout's own remote; the branch is the one chosen on the card.
  const repo = await checkoutRepo();
  const branch = (getSecret('GITHUB_BRANCH') || DEFAULT_BRANCH).trim();

  // With a token: GitHub's API with that token. Without one: the server's web
  // sign-in (GitHub CLI), which is also what git uses for Updates & rollbacks.
  let how: Check;
  let gh: (url: string) => Promise<{ ok: boolean; status: number; data: any }>;
  if (token) {
    how = ok('Access', 'Access token');
    gh = async (url) => {
      const res = await fetch(`https://api.github.com${url}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'rhc-admin' },
        signal: AbortSignal.timeout(TIMEOUT),
      });
      return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
    };
  } else {
    const login = await getGitHubLoginStatus(true);
    if (!login.available) {
      return { ok: false, summary: 'Not configured', checks: [fail('Access', 'No access token, and the GitHub CLI (gh) is not installed on this server for the web sign-in')] };
    }
    if (!login.signedIn) {
      return { ok: false, summary: 'Not signed in', checks: [fail('Access', 'Sign in with GitHub above, or set an access token')] };
    }
    how = ok('Access', `Web sign-in as ${login.login}`);
    gh = async (url) => {
      try {
        return { ok: true, status: 200, data: await ghApi(url.replace(/^\//, '')) };
      } catch (e: any) {
        const message = e?.message || 'Failed';
        return { ok: false, status: /not found/i.test(message) ? 404 : 0, data: { message } };
      }
    };
  }

  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    return { ok: false, summary: 'No repository', checks: [how, fail('Repository', 'The code on this server is not a GitHub checkout')] };
  }
  if (!BRANCH_RE.test(branch)) {
    return { ok: false, summary: 'Branch not valid', checks: [how, fail('Branch', `"${branch}" is not a branch name: choose the branch on the card`)] };
  }
  try {
    const r = await gh(`/repos/${repo}`);
    if (!r.ok) {
      return { ok: false, summary: r.status === 404 ? 'Repository not found, or no access to it' : 'GitHub refused the request', checks: [how, fail('Repository', r.data?.message || `HTTP ${r.status}`)] };
    }
    const canPush = !!r.data?.permissions?.push;
    const b = await gh(`/repos/${repo}/branches/${encodeURIComponent(branch)}`);
    const checks: Check[] = [
      how,
      ok('Repository', `${r.data.full_name} (${r.data.private ? 'private' : 'public'})`),
      b.ok ? ok('Branch', `${branch} at ${String(b.data?.commit?.sha || '').slice(0, 8)}: ${b.data?.commit?.commit?.message?.split('\n')[0] || ''}`) : fail('Branch', `${branch}: ${b.data?.message || `HTTP ${b.status}`}`),
      canPush ? ok('Write access', 'Can push (needed for rollbacks)') : fail('Write access', token ? 'Read-only: give the token Contents: Read and write' : 'Read-only: this account cannot push to the repository'),
    ];
    return { ok: b.ok && canPush, summary: b.ok && canPush ? `Connected to ${r.data.full_name}` : 'Connected, but see below', checks };
  } catch (e: any) {
    return { ok: false, summary: 'GitHub test failed', checks: [how, fail('Network', e?.message || 'Failed')] };
  }
}

/** Read-only: refreshes the access token, reads the organization and one lead. */
async function testZoho(): Promise<TestResult> {
  const st = getZohoStatus();
  if (!st.configured) {
    return { ok: false, summary: 'Not configured', checks: [fail('Client', 'Save the client ID and client secret first')] };
  }
  if (!st.connected) {
    return { ok: false, summary: 'Not connected', checks: [fail('Sign-in', 'Press Connect with Zoho')] };
  }
  const checks: Check[] = [];
  try {
    const org = await zohoCrm('GET', '/org');
    const data: any = await org.json().catch(() => ({}));
    if (!org.ok) {
      return { ok: false, summary: 'Zoho rejected the request', checks: [fail('Organization', data?.message || data?.code || `HTTP ${org.status}`)] };
    }
    const o = data?.org?.[0];
    checks.push(ok('Sign-in', `Connected (data center ${st.dataCenter})`));
    checks.push(ok('Organization', o?.company_name ? `${o.company_name}${o.zgid ? ` (org ${o.zgid})` : ''}` : 'Readable'));
    const leads = await zohoCrm('GET', '/Leads?fields=Last_Name&per_page=1');
    if (leads.ok || leads.status === 204) checks.push(ok('Leads', 'The connection can read leads'));
    else {
      const l: any = await leads.json().catch(() => ({}));
      checks.push(fail('Leads', l?.message || l?.code || `HTTP ${leads.status}`));
    }
    const allOk = checks.every((c) => c.ok);
    return { ok: allOk, summary: allOk ? 'Connected to Zoho CRM' : 'Connected, but see below', checks };
  } catch (e: any) {
    return { ok: false, summary: 'Zoho CRM test failed', checks: [...checks, fail('Connection', e?.message || 'Failed')] };
  }
}

const HANDLERS: Record<string, () => Promise<TestResult>> = {
  telegram: testTelegram,
  smtp: testSmtp,
  whatsapp: testWhatsApp,
  recaptcha: testRecaptcha,
  ipinfo: testIpinfo,
  'google-analytics-sa': testGoogleAnalyticsSA,
  aikido: testAikido,
  pagespeed: testPageSpeed,
  brevo: testBrevo,
  hubspot: testHubSpot,
  'zoho-crm': testZoho,
  apollo: testApollo,
  neverbounce: testNeverBounce,
  'buffer-social': testBuffer,
  github: testGitHub,
  stripe: testStripe,
};

export async function POST(request: NextRequest) {
  const auth = await checkAdmin(request);
  if (!auth.authorized) return auth.response;

  let body: any = {};
  try { body = await request.json(); } catch {}
  const integrationId = String(body?.integrationId || '');

  const handler = HANDLERS[integrationId];
  if (!handler) {
    return NextResponse.json(
      { ok: false, summary: 'No test available for this integration', checks: [] },
      { status: 200 }
    );
  }

  try {
    const result = await handler();
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, summary: 'Test crashed', checks: [{ name: 'handler', ok: false, message: e?.message || 'Unknown error' }] },
      { status: 200 }
    );
  }
}
