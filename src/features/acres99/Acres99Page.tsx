import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionRegion, FunctionsHttpError } from '@supabase/supabase-js';
import { KeyRound, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/fetchAll';
import { useAuth } from '../auth/AuthProvider';

type Row = {
  response_key: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  received_on: string | null;
  listing: string | null;
  locality: string | null;
  city: string | null;
  price: string | null;
  status: string | null;
  lead_score: number | null;
  enquiry_count: number | null;
};

type SessionStatus = { saved_at: string | null; last_synced_at?: string | null; last_error?: string | null };

const PAGE = 50;
const COLUMNS = 'response_key, name, phone, email, received_on, listing, locality, city, price, status, lead_score, enquiry_count';

/** Calls the acres99 Edge Function, run in Mumbai so that 99acres sees a request from India. */
async function acres99<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('acres99', { body, region: FunctionRegion.ApSouth1 });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const detail = await error.context.json().catch(() => null);
      throw new Error(detail?.error ?? 'The request failed');
    }
    throw new Error('Could not reach the 99acres service. Is the acres99 function deployed?');
  }
  return data as T;
}

const day = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
const when = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function SessionForm({ onSaved }: { onSaved: (total: number) => void }) {
  const [curl, setCurl] = useState('');
  const save = useMutation({
    mutationFn: () => acres99<{ total: number }>({ action: 'save_session', curl }),
    onSuccess: ({ total }) => {
      setCurl('');
      onSaved(total);
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="mb-4 space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>
          Open <a className="text-indigo-600 underline" href="https://www.99acres.com/my99acres/all_responses/ALL" target="_blank" rel="noreferrer">All responses</a> in 99acres, signed in.
        </li>
        <li>Open DevTools (Cmd+Option+I or F12) → Network, then reload the page.</li>
        <li>Right-click the “getAllResponsesV3” request → Copy → Copy as cURL (bash).</li>
      </ol>
      <label htmlFor="acres99-curl" className="sr-only">cURL command</label>
      <textarea
        id="acres99-curl"
        rows={6}
        spellCheck={false}
        autoComplete="off"
        placeholder="curl 'https://www.99acres.com/seller-aggregator/…"
        className="w-full rounded-lg border border-slate-300 p-2 font-mono text-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
        value={curl}
        onChange={(e) => setCurl(e.target.value)}
      />
      <p className="text-xs text-slate-500">This contains your 99acres login. It is stored on the server and is never shown again.</p>
      {save.error && <p role="alert" className="text-sm text-red-600">{save.error.message}</p>}
      <button type="submit" disabled={!curl.trim() || save.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
        {save.isPending ? 'Checking…' : 'Check and save'}
      </button>
    </form>
  );
}

export function Acres99Page() {
  const qc = useQueryClient();
  const { role } = useAuth();
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const status = useQuery({ queryKey: ['acres99', 'status'], queryFn: () => acres99<SessionStatus>({ action: 'status' }) });

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['acres99', 'responses'],
    queryFn: () =>
      fetchAll<Row>((from, to) =>
        supabase.from('acres99_responses').select(COLUMNS)
          .order('received_on', { ascending: false, nullsFirst: false }).order('response_key').range(from, to),
      ),
  });

  const sync = useMutation({
    mutationFn: () => acres99<{ fetched: number }>({ action: 'sync' }),
    onMutate: () => setNotice(null),
    onSuccess: ({ fetched }) => setNotice(`Fetched ${fetched} leads from 99acres.`),
    // A sync that stops part way has still saved the earlier pages.
    onSettled: () => qc.invalidateQueries({ queryKey: ['acres99'] }),
  });

  const q = search.trim().toLowerCase();
  const rows = q
    ? data.filter((r) => [r.name, r.phone, r.phone?.replace(/\D/g, ''), r.email, r.listing, r.locality, r.city].some((v) => v?.toLowerCase().includes(q)))
    : data;

  const session = status.data;
  const problem = status.error?.message ?? sync.error?.message ?? session?.last_error;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold">99acres leads</h1>
          <p className="text-sm text-slate-500">
            {data.length} lead{data.length === 1 ? '' : 's'}
            {session?.last_synced_at && ` · synced ${when(session.last_synced_at)}`}
            {session?.saved_at && ` · login saved ${when(session.saved_at)}`}
          </p>
        </div>
        {role === 'admin' && (
          <button type="button" aria-expanded={editing} onClick={() => setEditing((v) => !v)} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">
            <KeyRound className="size-4" /> {session?.saved_at ? 'Update login' : 'Add login'}
          </button>
        )}
        <button type="button" disabled={!session?.saved_at || sync.isPending} onClick={() => sync.mutate()} className="flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          <RefreshCw className={`size-4 ${sync.isPending ? 'animate-spin' : ''}`} /> {sync.isPending ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      {editing && role === 'admin' && (
        <SessionForm
          onSaved={(total) => {
            setEditing(false);
            sync.reset();
            setNotice(`Login saved. 99acres reports ${total} leads; press Sync now to fetch them.`);
            qc.invalidateQueries({ queryKey: ['acres99', 'status'] });
          }}
        />
      )}

      {problem && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{problem}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}

      <input
        type="search"
        aria-label="Search leads"
        placeholder="Search name, phone, email, listing, locality…"
        className="mb-3 w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setShown(PAGE);
        }}
      />

      {isLoading && <p className="text-slate-500">Loading…</p>}
      {error && <p role="alert" className="text-sm text-red-600">Failed to load: {(error as Error).message}</p>}

      <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-100">
            <tr>
              {['Received', 'Contact', 'Interested in', 'Location', 'Price', 'Status', 'Score'].map((h) => (
                <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r) => (
              <tr key={r.response_key} className="border-t border-slate-200 align-top">
                <td className="whitespace-nowrap px-4 py-2.5">{day(r.received_on)}</td>
                <td className="px-4 py-2.5">
                  <div className="font-medium">{r.name ?? '—'}</div>
                  {r.phone && <a className="block whitespace-nowrap text-indigo-600" href={`tel:${r.phone.replace(/-/g, '')}`}>{r.phone}</a>}
                  {r.email && <a className="block break-all text-xs text-slate-500" href={`mailto:${r.email}`}>{r.email}</a>}
                </td>
                <td className="min-w-64 px-4 py-2.5 text-slate-600">
                  {r.listing ?? '—'}
                  {(r.enquiry_count ?? 0) > 1 && <div className="text-xs text-slate-500">{r.enquiry_count} enquiries</div>}
                </td>
                <td className="px-4 py-2.5">{[r.locality, r.city].filter(Boolean).join(', ') || '—'}</td>
                <td className="whitespace-nowrap px-4 py-2.5">{r.price ?? '—'}</td>
                <td className="px-4 py-2.5">{r.status ?? '—'}</td>
                <td className="px-4 py-2.5">{r.lead_score ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!isLoading && !error && rows.length === 0 && (
          <p className="p-6 text-center text-slate-500">{data.length ? 'No leads match your search.' : 'No leads fetched yet.'}</p>
        )}
      </div>

      {rows.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-3 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50">
          Show more ({rows.length - shown} left)
        </button>
      )}
    </div>
  );
}
