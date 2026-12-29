import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, MessageCircle, Pencil, Plus, SlidersHorizontal, Trash2, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { canEditLeads, useAuth } from '../auth/AuthProvider';
import { field, friendlyError } from '../admin/ResourcePage';
import { useOptions } from '../admin/useOptions';
import { BuilderList } from './BuilderList';
import { LastStatusUpdate } from './LastStatusUpdate';
import { LeadCard } from './LeadCard';
import { LeadForm } from './LeadForm';
import { downloadSample } from './import/download';
import { AssigneeSelect } from './AssigneeSelect';
import { useArchiveLead } from './useArchiveLead';
import { assigneeName, useAssignees } from './useAssignees';
import { CATEGORY_LABEL, COMPLETION_LABEL, formatBudget, PROJECT_TYPE_LABEL, QUALITY_LABEL, QUALITY_TONE, type CompletionType, type Lead, type ProjectType, type Quality } from './types';

const PAGE_SIZES = [10, 25, 50, 100, 200];
const SEARCH_DELAY_MS = 300;

const LEAD_SELECT =
  '*, contacts(name, email, contact_phones(id, country_code, number, has_whatsapp)), lead_source_links(lead_source_id, lead_sources(name)), lead_statuses(name), lead_assignees(profile_id, profiles(full_name, email)), lead_status_log(from_status, to_status, note, changed_at, profiles(full_name, email)), lead_builders(builder_id, is_enquired, builders(name)), lead_locations(location_id, locations(name))';

/** The value once it has stopped changing, so that typing does not query on every key press. */
function useDebounced(value: string, delay: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

export function LeadsPage() {
  const qc = useQueryClient();
  const { role } = useAuth();
  const canWrite = canEditLeads(role);
  // Sales users only ever receive their own leads, so assignment columns/filters are for staff.
  const isStaff = role === 'admin' || role === 'editor';
  const assignees = useAssignees(isStaff);
  // Tab, search, filters and paging live in the URL, so they survive opening a lead and coming back.
  const [params, setParams] = useSearchParams();
  const setParam = (key: string, value: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page'); // a new filter starts from the first page
      return next;
    }, { replace: true });
  const tab = params.get('tab') === 'archived' ? 'archived' : 'active';
  const search = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const quality = params.get('quality') ?? '';
  const source = params.get('source') ?? '';
  const assignee = params.get('assignee') ?? '';
  const type = params.get('type') ?? '';
  const looking = params.get('looking') ?? '';
  const pageSize = PAGE_SIZES.find((n) => n === Number(params.get('size'))) ?? 25;
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const archive = useArchiveLead();
  // The lead whose assignee dropdown is open stays listed even once it no longer matches the assignee
  // filter, so that several people can be ticked.
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const assigning = (id: string) => (open: boolean) => setAssigningId((current) => (open ? id : current === id ? null : current));
  const sources = useOptions('lead_sources', 'name', 'sort_order');
  const [editing, setEditing] = useState<Lead | 'new' | null>(null);
  const statuses = useOptions('lead_statuses', 'name', 'sort_order');
  // Phones only: the filter dropdowns stay folded away so the leads are visible without scrolling.
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = [status, quality, source, assignee, type, looking].filter(Boolean).length;

  // One page at a time: searching, filtering and counting happen in the database (search_leads).
  const filters = {
    p_archived: tab === 'archived',
    p_search: useDebounced(search.trim(), SEARCH_DELAY_MS),
    p_status: status || null,
    p_quality: quality || null,
    p_source: source || null,
    p_assignee: assignee && assignee !== 'none' ? assignee : null,
    p_unassigned: assignee === 'none',
    p_type: type || null,
    p_looking: looking || null,
    p_keep: assignee ? assigningId : null,
  };
  const { data, isLoading, isPlaceholderData, error } = useQuery({
    queryKey: ['leads', 'list', filters, page, pageSize],
    placeholderData: keepPreviousData, // the old rows stay up while the next ones load
    queryFn: async () => {
      const fetchPage = (n: number) =>
        supabase
          .rpc('search_leads', filters, { count: 'exact' })
          .select(LEAD_SELECT)
          .order('created_at', { ascending: false })
          .order('id') // imported leads share one created_at
          .order('changed_at', { referencedTable: 'lead_status_log', ascending: false })
          .limit(1, { referencedTable: 'lead_status_log' }) // only the latest is shown
          .range((n - 1) * pageSize, n * pageSize - 1);
      let shown = page;
      let result = await fetchPage(shown);
      // Past the end (the last lead on the last page was archived, or an old link): show the last page.
      if (page > 1 && (result.error?.code === 'PGRST103' || result.data?.length === 0)) {
        const first = await fetchPage(1);
        shown = Math.max(1, Math.ceil((first.count ?? 0) / pageSize));
        result = shown > 1 ? await fetchPage(shown) : first;
      }
      if (result.error) throw result.error;
      return { leads: result.data as unknown as Lead[], total: result.count ?? 0, page: shown };
    },
  });
  const { data: counts } = useQuery({
    queryKey: ['leads', 'counts'],
    queryFn: async () => {
      const count = () => supabase.from('leads').select('id', { count: 'exact', head: true });
      const [active, archived] = await Promise.all([count().is('archived_at', null), count().not('archived_at', 'is', null)]);
      if (active.error || archived.error) throw active.error ?? archived.error;
      return { active: active.count ?? 0, archived: archived.count ?? 0 };
    },
  });

  const del = useMutation({
    mutationFn: async (lead: Lead) => {
      const { data, error } = await supabase.from('leads').delete().eq('id', lead.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Not permitted, or the lead no longer exists.');
    },
    onSuccess: () => qc.invalidateQueries(),
  });

  const pageRows = data?.leads ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = data?.page ?? page;
  const start = (current - 1) * pageSize;
  const goToPage = (next: number) => {
    setParam('page', next > 1 ? String(next) : '');
    window.scrollTo({ top: 0 });
  };

  const actions = (l: Lead) =>
    canWrite && (
      <div className="flex justify-end gap-1">
        <button aria-label="Edit lead" onClick={() => setEditing(l)} className="rounded p-2.5 text-slate-500 hover:bg-slate-200 lg:p-1.5"><Pencil className="size-4" /></button>
        <button
          aria-label={l.archived_at ? 'Restore lead' : 'Archive lead'}
          title={l.archived_at ? 'Restore to active leads' : 'Archive'}
          disabled={archive.isPending}
          onClick={() => archive.mutate({ id: l.id, archive: !l.archived_at })}
          className="rounded p-2.5 text-slate-500 hover:bg-slate-200 disabled:opacity-50 lg:p-1.5"
        >
          {l.archived_at ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        </button>
        {isStaff && (
          <button
            aria-label="Delete lead"
            onClick={() => window.confirm('Delete this lead? The contact and phone numbers are kept.') && del.mutate(l)}
            className="rounded p-2.5 text-red-600 hover:bg-red-50 lg:p-1.5"
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Leads</h1>
          <p className="text-sm text-slate-500">
            {role === 'sales' ? 'Leads assigned to you. Leads you add are assigned to you automatically.' : 'Enquiries from prospective buyers. Phone numbers are unique per contact.'}
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {isStaff && (
              <div className="order-last flex w-full gap-4 text-sm text-indigo-600 sm:order-none sm:mr-2 sm:w-auto sm:gap-3">
                <button onClick={downloadSample} className="hover:underline">Sample CSV</button>
                <Link to="/leads/import" className="hover:underline">Import guide</Link>
              </div>
            )}
            {isStaff && (
              <Link to="/leads/import" className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ring-1 ring-slate-300 hover:bg-slate-50">
                <Upload className="size-4" /> Import CSV
              </Link>
            )}
            <button onClick={() => setEditing('new')} className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              <Plus className="size-4" /> Add lead
            </button>
          </div>
        )}
      </div>

      <div className="mb-4 flex w-fit rounded-lg bg-slate-100 p-1 text-sm">
        {([['active', 'Active', counts?.active], ['archived', 'Archived', counts?.archived]] as const).map(([key, text, count]) => (
          <button key={key} onClick={() => setParam('tab', key === 'archived' ? key : '')} className={`rounded-md px-3 py-1 font-medium ${tab === key ? 'bg-white shadow-sm' : 'text-slate-500'}`}>
            {text} <span className="text-slate-400">{count}</span>
          </button>
        ))}
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <div className="flex gap-2">
          <input type="search" className={`${field} min-w-0 flex-1`} placeholder="Search leads" title="Name, phone, enquiry, requirement, remarks, status notes or status" value={search} onChange={(e) => setParam('q', e.target.value)} />
          <button
            type="button"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((v) => !v)}
            className="flex shrink-0 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium ring-1 ring-slate-300 sm:hidden"
          >
            <SlidersHorizontal className="size-4" /> Filters{activeFilters > 0 && ` (${activeFilters})`}
          </button>
        </div>
        <div className={`${showFilters ? 'grid' : 'hidden'} grid-cols-2 gap-2 sm:contents`}>
          <select aria-label="Status" className={field} value={status} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">All statuses</option>
            {statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select aria-label="Quality" className={field} value={quality} onChange={(e) => setParam('quality', e.target.value)}>
            <option value="">All quality</option>
            {(Object.keys(QUALITY_LABEL) as Quality[]).map((q) => <option key={q} value={q}>{QUALITY_LABEL[q]}</option>)}
          </select>
          <select aria-label="Source" className={field} value={source} onChange={(e) => setParam('source', e.target.value)}>
            <option value="">All sources</option>
            {sources.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {isStaff && (
            <select aria-label="Assigned to" className={field} value={assignee} onChange={(e) => setParam('assignee', e.target.value)}>
              <option value="">All assignees</option>
              <option value="none">Unassigned</option>
              {/* Blocked staff are hidden; one already picked (from a saved link) stays so the dropdown matches the list. */}
              {assignees.filter((a) => !a.disabled || a.id === assignee).map((a) => <option key={a.id} value={a.id}>{assigneeName(a)}</option>)}
            </select>
          )}
          <select aria-label="Project type" className={field} value={type} onChange={(e) => setParam('type', e.target.value)}>
            <option value="">All types</option>
            {(Object.keys(PROJECT_TYPE_LABEL) as ProjectType[]).map((t) => <option key={t} value={t}>{PROJECT_TYPE_LABEL[t]}</option>)}
          </select>
          <select aria-label="Looking for" className={field} value={looking} onChange={(e) => setParam('looking', e.target.value)}>
            <option value="">Looking for: any</option>
            {(Object.keys(COMPLETION_LABEL) as CompletionType[]).map((c) => <option key={c} value={c}>{COMPLETION_LABEL[c]}</option>)}
          </select>
        </div>
      </div>

      {isLoading && <p className="text-slate-500">Loading…</p>}
      {error && <p role="alert" className="mb-3 text-sm text-red-600">Failed to load: {error.message}</p>}
      {archive.error && <p role="alert" className="mb-3 text-sm text-red-600">{friendlyError(archive.error)}</p>}
      {del.error && <p role="alert" className="mb-3 text-sm text-red-600">Delete failed: {friendlyError(del.error)}</p>}

      <ul aria-busy={isPlaceholderData} className={`grid gap-2.5 md:grid-cols-2 lg:hidden ${isPlaceholderData ? 'opacity-60' : ''}`}>
        {pageRows.map((l) => (
          <LeadCard key={l.id} lead={l} isStaff={isStaff} actions={actions(l)} onAssigningChange={assigning(l.id)} />
        ))}
      </ul>

      <div aria-busy={isPlaceholderData} className={`hidden overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200 lg:block ${isPlaceholderData ? 'opacity-60' : ''}`}>
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-100">
            <tr>
              {['Name', 'Phone', 'Enquiry', 'Status', 'Requirement', 'Allocated Builders', 'Type', 'Kind', 'Looking For', 'Locations', 'Budget', 'Quality', 'Source', ...(isStaff ? ['Assigned to'] : []), 'Added'].map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{h}</th>
              ))}
              {canWrite && <th className="w-32 px-4 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((l) => (
              <tr key={l.id} className="border-t border-slate-200 align-top hover:bg-slate-50">
                <td className="px-4 py-2.5">
                  <Link to={`/leads/${l.id}`} className="font-medium text-indigo-600 hover:underline">{l.contacts?.name}</Link>
                  {l.contacts?.email && <div className="text-xs text-slate-500">{l.contacts.email}</div>}
                </td>
                <td className="px-4 py-2.5">
                  {l.contacts?.contact_phones.map((p) => (
                    <div key={p.id} className="flex items-center gap-1 whitespace-nowrap">
                      {p.country_code} {p.number}
                      {p.has_whatsapp && <MessageCircle aria-label="WhatsApp" className="size-3.5 text-green-600" />}
                    </div>
                  ))}
                </td>
                <td className="px-4 py-2.5"><span className="line-clamp-2 min-w-40 text-slate-600">{l.enquiry ?? '—'}</span></td>
                <td className="px-4 py-2.5">
                  <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{l.lead_statuses?.name}</span>
                  <div className="mt-1 min-w-48">
                    <LastStatusUpdate entry={l.lead_status_log?.[0]} />
                  </div>
                </td>
                <td className="px-4 py-2.5"><span className="line-clamp-2 min-w-40 text-slate-600">{l.requirement ?? '—'}</span></td>
                <td className="px-4 py-2.5"><BuilderList builders={l.lead_builders} /></td>
                <td className="px-4 py-2.5">{l.project_types.length ? l.project_types.map((t) => PROJECT_TYPE_LABEL[t]).join(', ') : '—'}</td>
                <td className="px-4 py-2.5">{l.categories.length ? l.categories.map((c) => CATEGORY_LABEL[c]).join(', ') : '—'}</td>
                <td className="px-4 py-2.5">{l.completion_types.length ? l.completion_types.map((c) => COMPLETION_LABEL[c]).join(', ') : '—'}</td>
                <td className="px-4 py-2.5">
                  {l.lead_locations.length ? l.lead_locations.map((x) => x.locations?.name).filter(Boolean).join(', ') : '—'}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">{formatBudget(l.budget_min_lakhs, l.budget_max_lakhs)}</td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${QUALITY_TONE[l.quality]}`}>{QUALITY_LABEL[l.quality]}</span>
                </td>
                <td className="px-4 py-2.5">{l.lead_source_links.length ? l.lead_source_links.map((x) => x.lead_sources?.name).filter(Boolean).join(', ') : '—'}</td>
                {isStaff && <td className="whitespace-nowrap px-4 py-2.5"><AssigneeSelect leadId={l.id} value={l.lead_assignees.map((x) => x.profile_id)} compact onOpenChange={assigning(l.id)} /></td>}
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{new Date(l.created_at).toLocaleDateString()}</td>
                {canWrite && <td className="px-4 py-2.5">{actions(l)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && total === 0 && <p className="p-6 text-center text-slate-500">{tab === 'archived' ? 'No archived leads.' : 'No leads found.'}</p>}

      {total > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>Showing {start + 1}–{start + pageRows.length} of {total}</span>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2">
              Per page
              <select aria-label="Leads per page" className={`${field} !w-auto`} value={pageSize} onChange={(e) => setParam('size', e.target.value)}>
                {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-1">
              <button aria-label="Previous page" disabled={isPlaceholderData || current <= 1} onClick={() => goToPage(current - 1)} className="rounded p-2.5 hover:bg-slate-200 lg:p-1.5 disabled:opacity-40 disabled:hover:bg-transparent"><ChevronLeft className="size-4" /></button>
              <span className="px-1">Page {current} of {pages}</span>
              <button aria-label="Next page" disabled={isPlaceholderData || current >= pages} onClick={() => goToPage(current + 1)} className="rounded p-2.5 hover:bg-slate-200 lg:p-1.5 disabled:opacity-40 disabled:hover:bg-transparent"><ChevronRight className="size-4" /></button>
            </div>
          </div>
        </div>
      )}

      {editing && <LeadForm lead={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
