type Person = { id: string; full_name: string | null; email: string | null };

export type Task = {
  id: string;
  lead_id: string | null;
  task_type_id: string;
  due_at: string;
  notes: string | null;
  completed_at: string | null;
  task_types: { name: string } | null;
  creator: Person | null;
  leads: { contacts: { name: string; contact_phones: { country_code: string; number: string }[] } | null; lead_assignees: { profiles: Person | null }[] } | null;
};

export const TASK_SELECT =
  '*, task_types(name), creator:profiles!created_by(id, full_name, email), leads(contacts(name, contact_phones(country_code, number)), lead_assignees(profiles(id, full_name, email)))';

/** The people assigned to the task's lead, or whoever added it when there is no lead or nobody is assigned. */
export function taskOwners(task: Task): Person[] {
  const assigned = task.leads?.lead_assignees.flatMap((a) => a.profiles ?? []) ?? [];
  return assigned.length ? assigned : task.creator ? [task.creator] : [];
}

/** ISO timestamp -> value for <input type="datetime-local"> in the user's timezone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type DueGroup = 'overdue' | 'today' | 'upcoming';

/** Overdue = due before today (a task due earlier today still counts as today). */
export function dueGroup(iso: string, now = new Date()): DueGroup {
  const due = new Date(iso);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (due < startOfToday) return 'overdue';
  return due < startOfTomorrow ? 'today' : 'upcoming';
}

export const formatDue = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
