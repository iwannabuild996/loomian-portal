import type { Lead } from './types';

/** The latest status log entry on the leads list: what changed, when, by whom, and its note. */
export function LastStatusUpdate({ entry }: { entry: NonNullable<Lead['lead_status_log']>[number] | undefined }) {
  // A new lead's first entry has no previous status and usually no note: nothing has been updated yet.
  if (!entry || (!entry.from_status && !entry.note)) return null;
  const who = entry.profiles?.full_name || entry.profiles?.email;
  return (
    <div className="min-w-0">
      <div className="text-xs text-slate-500">
        {new Date(entry.changed_at).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
        {who && ` · ${who}`}
      </div>
      <div className="break-words">
        {entry.from_status && `${entry.from_status} → `}
        <b className="font-medium">{entry.to_status}</b>
      </div>
      {entry.note && <p className="line-clamp-2 break-words text-slate-600">{entry.note}</p>}
    </div>
  );
}
