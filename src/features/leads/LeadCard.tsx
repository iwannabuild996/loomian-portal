import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AssigneeSelect } from './AssigneeSelect';
import { BuilderList } from './BuilderList';
import { LastStatusUpdate } from './LastStatusUpdate';
import { PhoneActions } from './PhoneActions';
import { CATEGORY_LABEL, COMPLETION_LABEL, formatBudget, PROJECT_TYPE_LABEL, QUALITY_LABEL, QUALITY_TONE, type Lead } from './types';

/** One lead on phones and tablets, where the desktop table is too wide to use. Empty details are left out. */
export function LeadCard({ lead: l, isStaff, actions, onAssigningChange }: { lead: Lead; isStaff: boolean; actions: ReactNode; onAssigningChange?: (open: boolean) => void }) {
  const update = l.lead_status_log?.[0];
  const details: [string, ReactNode][] = [
    ['Budget', l.budget_min_lakhs == null && l.budget_max_lakhs == null ? '' : formatBudget(l.budget_min_lakhs, l.budget_max_lakhs)],
    ['Type', l.project_types.map((t) => PROJECT_TYPE_LABEL[t]).join(', ')],
    ['Kind', l.categories.map((c) => CATEGORY_LABEL[c]).join(', ')],
    ['Looking For', l.completion_types.map((c) => COMPLETION_LABEL[c]).join(', ')],
    ['Locations', l.lead_locations.map((x) => x.locations?.name).filter(Boolean).join(', ')],
    ['Builders', l.lead_builders.some((x) => x.builders?.name) && <BuilderList builders={l.lead_builders} />],
    ['Source', l.lead_source_links.map((x) => x.lead_sources?.name).filter(Boolean).join(', ')],
  ];

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-xl bg-white p-3 text-[13px] shadow-sm ring-1 ring-slate-200">
      <div>
        <div className="flex items-start justify-between gap-2">
          <Link to={`/leads/${l.id}`} className="min-w-0 break-words text-[15px] font-semibold leading-snug text-indigo-600">{l.contacts?.name}</Link>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${QUALITY_TONE[l.quality]}`}>{QUALITY_LABEL[l.quality]}</span>
        </div>
        {l.contacts?.email && <div className="break-all text-xs text-slate-500">{l.contacts.email}</div>}
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{l.lead_statuses?.name}</span>
          Added {new Date(l.created_at).toLocaleDateString()}
        </div>
      </div>

      {l.contacts?.contact_phones.map((p) => <PhoneActions key={p.id} countryCode={p.country_code} number={p.number} />)}

      {update && (update.from_status || update.note) && (
        <div className="rounded-lg bg-slate-50 px-2 py-1.5">
          <LastStatusUpdate entry={update} />
        </div>
      )}

      {[['Enquiry', l.enquiry], ['Requirement', l.requirement]].map(
        ([name, text]) =>
          text && (
            <div key={name}>
              <div className="text-xs text-slate-500">{name}</div>
              <p className="line-clamp-2 break-words">{text}</p>
            </div>
          ),
      )}

      {details.some(([, value]) => value) && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {details.map(
            ([name, value]) =>
              value && (
                <div key={name} className="min-w-0">
                  <dt className="text-xs text-slate-500">{name}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ),
          )}
        </dl>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2">
        {isStaff && <AssigneeSelect leadId={l.id} value={l.lead_assignees.map((x) => x.profile_id)} compact onOpenChange={onAssigningChange} />}
        <div className="ml-auto">{actions}</div>
      </div>
    </li>
  );
}
