// Fetches leads from the 99acres seller account. The login is a "Copy as cURL" paste kept server side
// (acres99_session), which is why this needs the service role. Deploy:
// `supabase functions deploy acres99` (after applying migration 0041_acres99.sql).
//
// POST { action: 'status' }                  admin/editor: when the session was saved and last synced
// POST { action: 'save_session', curl }      admin: check the pasted cURL works, then store it
// POST { action: 'sync' }                    admin/editor: fetch every page into acres99_responses
import { createClient } from 'npm:@supabase/supabase-js@2';
import { API_PATH, parseCurl, readPage, toRow } from './parse.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
};

const PAGE_SIZE = 25;
const MAX_PAGES = 200;
const PAGE_DELAY_MS = 500;
const TIME_BUDGET_MS = 100_000; // stop cleanly before the platform kills the request

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function fetchPage(headers: Record<string, string>, page: number) {
  const params = new URLSearchParams({
    leadInfo: 'false', currentPage: String(page), pageSize: String(PAGE_SIZE), responseType: 'UNIFIED',
    month: 'h_all', responseStatus: 'ALL', sortBy: 'desc', leadScore: '1', fromFilter: 'A', filter: 'ALL',
  });
  // redirect 'manual': never carry the login cookies to another address.
  const response = await fetch(`https://www.99acres.com${API_PATH}?${params}`, {
    headers, redirect: 'manual', signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      response.status >= 300 && response.status < 500
        ? `99acres refused the request (HTTP ${response.status}). The session has expired or is blocked: paste a fresh cURL.`
        : `99acres returned HTTP ${response.status}. Try again later.`,
    );
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error('99acres did not return data. The session has expired or is blocked: paste a fresh cURL.');
  }
  return readPage(data);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: caller, error: authError } = await admin.auth.getUser(token);
  if (authError || !caller.user) return reply(401, { error: 'Not signed in' });
  const { data: profile } = await admin.from('profiles').select('role, disabled').eq('id', caller.user.id).single();
  if (!profile || profile.disabled || !['admin', 'editor'].includes(profile.role)) return reply(403, { error: 'Not permitted' });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Invalid request' });
  }

  const session = () => admin.from('acres99_session').select('*').maybeSingle();

  try {
    switch (body.action) {
      case 'status': {
        const { data, error } = await session();
        if (error) throw error;
        // Never send the headers back.
        return reply(200, data ? { saved_at: data.saved_at, last_synced_at: data.last_synced_at, last_error: data.last_error } : { saved_at: null });
      }

      case 'save_session': {
        if (profile.role !== 'admin') return reply(403, { error: 'Only admins can change the 99acres login' });
        let headers: Record<string, string>;
        let total: number;
        try {
          headers = parseCurl(typeof body.curl === 'string' ? body.curl : '');
          ({ total } = await fetchPage(headers, 1)); // a bad paste must not replace a working login
        } catch (e) {
          return reply(400, { error: (e as Error).message });
        }
        const { error } = await admin.from('acres99_session')
          .upsert({ id: true, headers, saved_at: new Date().toISOString(), saved_by: caller.user.id, last_error: null });
        if (error) throw error;
        return reply(200, { total });
      }

      case 'sync': {
        const { data: saved, error } = await session();
        if (error) throw error;
        if (!saved) return reply(400, { error: 'No 99acres login saved yet. An admin has to paste the cURL first.' });

        const started = Date.now();
        const seen = new Set<string>();
        let total = 0;
        try {
          for (let page = 1; page <= MAX_PAGES; page++) {
            const result = await fetchPage(saved.headers, page);
            total = result.total;
            const now = new Date();
            const rows = result.records.filter(([key]) => !seen.has(key)).map(([key, record]) => toRow(key, record, now));
            if (!rows.length) break;
            rows.forEach((r) => seen.add(r.response_key));
            // Saved page by page, so a later failure keeps what was already fetched. Rows are grouped
            // by their columns: in one upsert, a column missing from a row would be written as null.
            for (const group of [rows.filter((r) => 'received_on' in r), rows.filter((r) => !('received_on' in r))]) {
              if (!group.length) continue;
              const { error: writeError } = await admin.from('acres99_responses').upsert(group);
              if (writeError) throw writeError;
            }
            if (seen.size >= total) break;
            if (Date.now() - started > TIME_BUDGET_MS) throw new Error('Ran out of time. Run the sync again.');
            await new Promise((resolve) => setTimeout(resolve, PAGE_DELAY_MS));
          }
        } catch (e) {
          const message = `Stopped after ${seen.size} leads: ${(e as Error).message}`;
          await admin.from('acres99_session').update({ last_error: message }).eq('id', true);
          return reply(502, { error: message });
        }
        await admin.from('acres99_session').update({ last_synced_at: new Date().toISOString(), last_error: null }).eq('id', true);
        return reply(200, { fetched: seen.size, total });
      }

      default:
        return reply(400, { error: 'Unknown action' });
    }
  } catch (e) {
    console.error(e);
    return reply(500, { error: (e as { message?: string }).message ?? 'The request failed' });
  }
});
