// Receives leads pushed by portals (Housing.com, 99acres, ...) and stores each request as received.
// Login checks are off for this function in supabase/config.toml (portals can't sign in; the secret token in the URL is the check):
//   supabase functions deploy lead-webhook
// (after applying migration 0042_lead_webhooks.sql)
//
// URL to give a portal:  https://<your-domain>/api/leads/<source>/<token>  (vercel.json proxies it to this function;
// the direct form is https://<project-ref>.supabase.co/functions/v1/lead-webhook/<source>/<token>)
// <source> and <token> come from the webhook_sources table (e.g. housing, acres99).
// Any JSON, form or plain-text body is accepted; parsing it into leads happens later from webhook_leads.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_BODY = 1_000_000;
const SECRET_HEADERS = new Set(['authorization', 'cookie', 'x-api-key', 'apikey']);

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Constant-time comparison, so the token can't be guessed by timing.
function same(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  // Path is /lead-webhook/<source>/<token> (some gateways keep the /functions/v1 prefix).
  const parts = new URL(req.url).pathname.split('/').filter(Boolean);
  const at = parts.indexOf('lead-webhook');
  const [source, token] = at >= 0 ? parts.slice(at + 1) : [];
  if (!source || !token) return reply(404, { error: 'Not found' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data: src } = await admin
    .from('webhook_sources').select('token, enabled').eq('source', source).maybeSingle();
  // Same answer for an unknown source and a wrong token.
  if (!src || !src.enabled || !same(src.token, token)) return reply(404, { error: 'Not found' });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, { error: 'Body too large' });

  const contentType = req.headers.get('content-type');
  let payload: unknown = null;
  try {
    if (contentType?.includes('application/x-www-form-urlencoded')) {
      payload = Object.fromEntries(new URLSearchParams(raw));
    } else if (raw.trim()) {
      payload = JSON.parse(raw);
    }
  } catch { /* not JSON: raw_body still has it */ }

  const headers: Record<string, string> = {};
  req.headers.forEach((value, key) => { if (!SECRET_HEADERS.has(key)) headers[key] = value; });

  const { error } = await admin.from('webhook_leads').insert({
    source,
    payload,
    raw_body: raw,
    content_type: contentType,
    headers,
    query: Object.fromEntries(new URL(req.url).searchParams),
  });
  // A 5xx makes the portal retry, so a lead isn't lost on a database hiccup.
  if (error) {
    console.error('lead-webhook insert failed', error.message);
    return reply(500, { error: 'Could not save' });
  }
  return reply(200, { success: true });
});
