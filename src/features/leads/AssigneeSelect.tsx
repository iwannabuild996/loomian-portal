import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../admin/ResourcePage';
import { AssigneePicker } from './AssigneePicker';
import type { Lead } from './types';

/** Admin/editor-only picker that changes a lead's assignees on the spot, without opening the edit form. */
export function AssigneeSelect({ leadId, value, compact = false, onOpenChange }: { leadId: string; value: string[]; compact?: boolean; onOpenChange?: (open: boolean) => void }) {
  const qc = useQueryClient();
  const failed = useRef(false);

  const mutationKey = ['assign', leadId];
  const assign = useMutation({
    mutationKey,
    scope: { id: `assign-${leadId}` }, // quick ticks are saved one after another, in order
    mutationFn: async ({ added, removed }: { next: string[]; added: string[]; removed: string[] }) => {
      if (added.length) {
        const { error } = await supabase.from('lead_assignees').insert(added.map((profile_id) => ({ lead_id: leadId, profile_id })));
        if (error) throw error;
      }
      if (removed.length) {
        const { error } = await supabase.from('lead_assignees').delete().eq('lead_id', leadId).in('profile_id', removed);
        if (error) throw error;
      }
    },
    // Show the tick at once: reloading the leads afterwards takes a while.
    onMutate: async ({ next }) => {
      await qc.cancelQueries({ queryKey: ['leads'] }); // a reload already under way would undo the tick
      const patch = (lead: Lead) => (lead.id === leadId ? { ...lead, lead_assignees: next.map((profile_id) => ({ profile_id, profiles: null })) } : lead);
      qc.setQueryData<Lead[]>(['leads'], (leads) => leads?.map(patch));
      qc.setQueryData<Lead | null>(['leads', leadId], (lead) => lead && patch(lead));
    },
    // A successful save needs no reload: the screen already shows it. After a failure, reload once the
    // last save is done, to put the ticks back.
    onError: () => {
      failed.current = true;
    },
    onSettled: () => {
      if (!failed.current || qc.isMutating({ mutationKey }) > 1) return;
      failed.current = false;
      void qc.invalidateQueries({ queryKey: ['leads'] });
    },
  });

  const change = (next: string[]) =>
    assign.mutate({ next, added: next.filter((id) => !value.includes(id)), removed: value.filter((id) => !next.includes(id)) });

  return (
    <div className="min-w-0 max-w-full">
      <AssigneePicker value={value} onChange={change} onOpenChange={onOpenChange} compact={compact} />
      {assign.error && <p role="alert" className="mt-1 text-xs text-red-600">{friendlyError(assign.error)}</p>}
    </div>
  );
}
