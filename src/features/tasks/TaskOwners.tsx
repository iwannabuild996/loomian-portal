import { assigneeName } from '../leads/useAssignees';
import type { Task } from './types';

/**
 * Who a task belongs to: the people assigned to its lead, or whoever added it when there is no lead
 * or nobody is assigned. The person who added it is also named when they are not one of the owners.
 */
export function TaskOwners({ task }: { task: Task }) {
  const assigned = task.leads?.lead_assignees.flatMap((a) => a.profiles ?? []) ?? [];
  const owners = assigned.length ? assigned : task.creator ? [task.creator] : [];
  const { creator } = task;
  const addedBy = creator && !owners.some((o) => o.id === creator.id) ? creator : null;

  return (
    <div className="space-y-1">
      {owners.map((o) => (
        <div key={o.id}>
          <p className="font-medium">{assigneeName(o)}</p>
          {o.full_name && o.email && <p className="text-xs text-slate-500">{o.email}</p>}
        </div>
      ))}
      {owners.length === 0 && <span className="text-slate-400">—</span>}
      {addedBy && <p className="text-xs text-slate-500">Added by {assigneeName(addedBy)}</p>}
    </div>
  );
}
