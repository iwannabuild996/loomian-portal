import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { field } from '../admin/ResourcePage';
import { assigneeName, useAssignees } from './useAssignees';

/** Multi-select dropdown of the people a lead can be assigned to. Controlled: value is a list of profile ids. */
export function AssigneePicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  onOpenChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const assignees = useAssignees();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    onOpenChange?.(true);
    // 'click', not 'mousedown': closing can remove this row from a filtered list, and moving the
    // rows before the click lands would make it miss what was clicked.
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('click', close);
    return () => {
      document.removeEventListener('click', close);
      onOpenChange?.(false); // also runs if the dropdown is removed while open
    };
    // onOpenChange is a new function on every render; only opening and closing matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Blocked users can't take new leads; keep them listed only while already assigned so they can be removed.
  const options = assignees.filter((a) => !a.disabled || value.includes(a.id));
  const names = assignees.filter((a) => value.includes(a.id)).map(assigneeName);
  const summary = names.length === 0 ? 'Unassigned' : compact ? names[0] : names.join(', ');
  // Kept outside the truncated text, so a long name can't hide that there are more people.
  const more = compact && names.length > 1 ? `+${names.length - 1}` : '';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Assigned to"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`${field} flex items-center justify-between gap-2 text-left ${compact ? '!w-auto min-w-36 max-w-full !py-1' : '!w-auto min-w-48 max-w-full'}`}
      >
        <span className={`min-w-0 truncate ${names.length ? '' : 'text-slate-500'}`}>{summary}</span>
        {more && <span className="shrink-0">{more}</span>}
        <ChevronDown className="ml-auto size-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <div className="absolute left-0 z-20 mt-1 max-h-60 min-w-56 max-w-[calc(100vw-4rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          {options.map((a) => (
            <label key={a.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50">
              <input
                type="checkbox"
                checked={value.includes(a.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, a.id] : value.filter((id) => id !== a.id))}
              />
              {assigneeName(a)} <span className="text-xs text-slate-500">({a.role})</span>
            </label>
          ))}
          {options.length === 0 && <p className="px-2 py-1.5 text-sm text-slate-500">No one to assign.</p>}
        </div>
      )}
    </div>
  );
}
