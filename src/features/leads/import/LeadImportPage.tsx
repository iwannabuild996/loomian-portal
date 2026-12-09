import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Upload } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { AssigneePicker } from '../AssigneePicker';
import { useAssignees } from '../useAssignees';
import { downloadSample } from './download';
import { buildPlan, decodeFile, findDuplicates, parseCsv, phoneKeys, COLUMN_GUIDE, type Lookups, type RowPlan } from './plan';

const PREVIEW_LIMIT = 100;

type Outcome = { ok: true; dryRun: boolean; created: number; skipped: number } | { ok: false; dryRun: boolean; message: string };

/** Which of these numbers already belong to a contact. Queried in batches to keep request URLs short. */
async function existingPhones(numbers: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < numbers.length; i += 200) {
    const { data, error } = await supabase.from('contact_phones').select('phone_e164').in('phone_e164', numbers.slice(i, i + 200));
    if (error) throw error;
    for (const r of data) found.add(r.phone_e164 as string);
  }
  return found;
}

const count = (n: number) => `${n} lead${n === 1 ? '' : 's'}`;

export function LeadImportPage() {
  const qc = useQueryClient();
  const assignees = useAssignees();
  const [file, setFile] = useState<{ name: string; table: string[][]; id: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [skipExisting, setSkipExisting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const { data: options, error: optionsError } = useQuery({
    queryKey: ['lead-import-options'],
    queryFn: async () => {
      const [sources, locations, builders] = await Promise.all([
        supabase.from('lead_sources').select('id, name').order('sort_order'),
        supabase.from('locations').select('id, name'),
        supabase.from('builders').select('id, name'),
      ]);
      for (const r of [sources, locations, builders]) if (r.error) throw r.error;
      return { sources: sources.data ?? [], locations: locations.data ?? [], builders: builders.data ?? [] };
    },
  });

  const lookups: Lookups | null = useMemo(() => (options && assignees.length ? { ...options, assignees: assignees.filter((a) => !a.disabled) } : null), [options, assignees]);
  const plan = useMemo(
    () => (file && lookups ? buildPlan(file.table, lookups, { sourceIds, assigneeIds }) : null),
    [file, lookups, sourceIds, assigneeIds],
  );

  const { data: existing, error: existingError } = useQuery({
    queryKey: ['lead-import-phones', file?.id],
    enabled: !!plan,
    queryFn: () => existingPhones([...new Set(plan!.rows.flatMap(phoneKeys))]),
  });

  const duplicates = useMemo(() => findDuplicates(plan?.rows ?? [], existing ?? new Set()), [plan, existing]);
  const invalid = plan?.rows.filter((r) => r.errors.length) ?? [];
  const todo = plan ? plan.rows.length - (skipExisting ? duplicates.size : 0) : 0;
  const imported = !!outcome && outcome.ok && !outcome.dryRun;
  const blocked = busy || !plan || !existing || plan.errors.length > 0 || invalid.length > 0 || todo === 0 || imported;

  const onFile = async (input: HTMLInputElement) => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    setOutcome(null);
    setFileError(null);
    setFile(null);
    try {
      if (/\.xlsx?$/i.test(f.name)) throw new Error('This is an Excel file. Save it as CSV first.');
      setFile({ name: f.name, table: parseCsv(decodeFile(await f.arrayBuffer())), id: Date.now() });
    } catch (e) {
      setFileError(`Could not read ${f.name}: ${(e as Error).message}`);
    }
  };

  const run = async (dryRun: boolean) => {
    if (!plan) return;
    setBusy(true);
    setOutcome(null);
    const rows = plan.rows.map((r) => ({ row: r.row, name: r.name, email: r.email, phones: r.phones, assignee_ids: r.assignee_ids, lead: r.lead }));
    const { data, error } = await supabase.rpc('import_leads', { p_rows: rows, p_skip_existing: skipExisting, p_dry_run: dryRun });
    if (error) {
      const message = error.code === 'PGRST202' ? 'The importer is not set up in the database yet. Apply migration 0039_import_leads.sql first.' : error.message;
      setOutcome({ ok: false, dryRun, message });
    } else {
      setOutcome({ ok: true, dryRun, ...(data as { created: number; skipped: number }) });
      if (!dryRun) await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'lead-import-phones' });
    }
    setBusy(false);
  };

  const names = (ids: unknown, list: { id: string; name: string }[]) =>
    (ids as string[]).map((id) => list.find((o) => o.id === id)?.name).filter(Boolean).join(', ') || '—';

  // Rows needing attention come first. Every row with an error is shown, however many there are.
  const rank = (r: RowPlan) => (r.errors.length ? 0 : duplicates.has(r.row) ? 1 : 2);
  const preview = [...(plan?.rows ?? [])].sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(PREVIEW_LIMIT, invalid.length));

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-indigo-600 hover:underline"><ArrowLeft className="size-4" /> Leads</Link>
      <div className="mb-4">
        <h1 className="text-2xl font-semibold">Import leads</h1>
        <p className="text-sm text-slate-500">Add many leads at once from a CSV file. You review every row before anything is saved.</p>
      </div>

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <h2 className="mb-1 font-semibold">1. Prepare the file</h2>
        <ol className="mb-3 list-decimal pl-5 text-sm text-slate-600">
          <li>Download the sample CSV and open it in Excel or Google Sheets.</li>
          <li>Replace the three sample rows with your leads. Keep the first row (the column names).</li>
          <li>Only <b>name</b> and <b>phone</b> are required.</li>
          <li>Save as CSV (in Excel, “CSV UTF-8”) and upload it below.</li>
        </ol>
        <p className="mb-3 text-sm text-amber-700">Format the phone columns as text so Excel does not turn long numbers into values like 9.19E+11.</p>
        <button onClick={downloadSample} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ring-slate-300 hover:bg-slate-50">
          <Download className="size-4" /> Download sample CSV
        </button>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-indigo-600">Column guide</summary>
          <table className="mt-2 w-full border-collapse">
            <tbody>
              {Object.entries(COLUMN_GUIDE).map(([column, help]) => (
                <tr key={column} className="border-t border-slate-100 align-top">
                  <td className="py-1.5 pr-4 font-mono text-xs">{column}</td>
                  <td className="py-1.5 text-slate-600">{help}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <h2 className="mb-1 font-semibold">2. Choose defaults (optional)</h2>
        <p className="mb-3 text-sm text-slate-600">Used for rows whose source or assignee cell is empty.</p>
        <span className="mb-1 block text-sm font-medium">Lead source</span>
        <div className="mb-3 flex flex-wrap gap-2">
          {options?.sources.map((s) => {
            const on = sourceIds.includes(s.id);
            return (
              <label key={s.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${on ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-300'}`}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => { setSourceIds((ids) => (on ? ids.filter((x) => x !== s.id) : [...ids, s.id])); setOutcome(null); }} />
                {s.name}
              </label>
            );
          })}
        </div>
        <span className="mb-1 block text-sm font-medium">Assigned to</span>
        <AssigneePicker value={assigneeIds} onChange={(ids) => { setAssigneeIds(ids); setOutcome(null); }} />
      </section>

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <h2 className="mb-2 font-semibold">3. Upload the CSV</h2>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700">
          <Upload className="size-4" /> Choose file
          <input type="file" accept=".csv,.tsv,text/csv" className="sr-only" onChange={(e) => onFile(e.target)} />
        </label>
        {file && <span className="ml-3 text-sm text-slate-600">{file.name}</span>}
      </section>

      {fileError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{fileError}</p>}
      {(optionsError || existingError) && <p role="alert" className="mb-3 text-sm text-red-600">Failed to load: {(optionsError ?? existingError)!.message}</p>}

      {plan && (
        <section className="space-y-3">
          <h2 className="font-semibold">4. Review</h2>

          {plan.errors.length > 0 && (
            <ul role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{plan.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          )}
          {plan.warnings.length > 0 && (
            <ul className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{plan.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          )}
          {invalid.length > 0 && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {invalid.length} row{invalid.length === 1 ? ' has' : 's have'} problems (row {invalid.map((r) => r.row).join(', ')}). Fix the file and upload it again.
            </p>
          )}

          {plan.rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-slate-600">{count(plan.rows.length)} in the file, {duplicates.size} with a phone number already in use</span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={skipExisting} disabled={busy || imported} onChange={(e) => { setSkipExisting(e.target.checked); setOutcome(null); }} />
                  Skip those {duplicates.size === 1 ? 'row' : 'rows'}
                </label>
              </div>
              {!skipExisting && duplicates.size > 0 && (
                <p className="text-sm text-amber-700">A new lead will be added to the existing contact for each of those rows.</p>
              )}

              <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
                <table className="w-full border-collapse text-sm">
                  <thead className="bg-slate-100">
                    <tr>
                      {['Row', 'Name', 'Phone', 'Source', 'Assigned to', 'Check'].map((h) => (
                        <th key={h} className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r) => (
                      <tr key={r.row} className="border-t border-slate-200 align-top">
                        <td className="px-3 py-2 text-slate-500">{r.row}</td>
                        <td className="px-3 py-2 font-medium">{r.name || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2">{phoneKeys(r).join(', ') || '—'}</td>
                        <td className="px-3 py-2">{names(r.lead.lead_source_ids, options?.sources ?? [])}</td>
                        <td className="px-3 py-2">{names(r.assignee_ids, assignees.map((a) => ({ id: a.id, name: a.full_name || a.email || '—' })))}</td>
                        <td className="px-3 py-2">
                          {r.errors.length > 0 ? (
                            <span className="text-red-700">{r.errors.join('; ')}</span>
                          ) : duplicates.has(r.row) ? (
                            <span className="text-amber-700">{skipExisting ? 'Skipped: ' : ''}{duplicates.get(r.row)}</span>
                          ) : (
                            <span className="text-green-700">Ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.rows.length > preview.length && <p className="text-xs text-slate-500">Showing {preview.length} of {plan.rows.length} rows. All rows with errors are shown, listed first.</p>}
            </>
          )}

          <div className="sticky bottom-0 -mx-1 border-t border-slate-200 bg-slate-50/95 px-1 py-3">
            {outcome && !outcome.ok && (
              <p role="alert" className="mb-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {outcome.dryRun ? 'The database check failed' : 'Import failed, nothing was saved'}: {outcome.message}
              </p>
            )}
            {outcome?.ok && (
              <p role="status" className="mb-2 rounded-lg bg-green-50 p-3 text-sm text-green-700">
                {outcome.dryRun ? `Database check passed: ${count(outcome.created)} would be added` : `Imported ${count(outcome.created)}`}, {outcome.skipped} skipped.
                {outcome.dryRun ? ' Nothing has been saved yet.' : <> <Link to="/leads" className="underline">View leads</Link></>}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-600">{todo ? `${count(todo)} will be added, all or nothing.` : 'Nothing to import.'}</p>
              <div className="flex gap-2">
                <button onClick={() => run(true)} disabled={blocked} className="rounded-lg px-4 py-2 text-sm ring-1 ring-slate-300 hover:bg-white disabled:opacity-50">Check with database</button>
                <button onClick={() => run(false)} disabled={blocked} className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
                  {busy ? 'Working…' : 'Import'}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
