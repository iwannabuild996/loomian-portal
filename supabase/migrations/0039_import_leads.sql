-- All-or-nothing bulk lead importer. The web app parses the CSV and sends the reviewed rows; this
-- function saves them through save_lead in ONE transaction: if any row fails, nothing is saved.
-- With p_dry_run = true the whole import runs and is then rolled back.
--
-- Runs as the caller (security invoker), so row level security still applies.
-- p_rows = [{ "row": int, "name": text, "email": text, "phones": [...] (as save_lead),
--             "assignee_ids": [uuid], "lead": { ... } (as save_lead) }]
-- p_skip_existing: leave out rows whose phone already belongs to a contact (including one created
-- by an earlier row of the same file), so uploading a file twice does not duplicate leads.

create function import_leads(p_rows jsonb, p_skip_existing boolean default true, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  r jsonb;
  v_lead uuid;
  n_created int := 0;
  n_skipped int := 0;
begin
  if not current_role_is('admin', 'editor') then
    raise exception 'Not permitted';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'Import at most 1000 leads at a time';
  end if;

  begin
    for r in select * from jsonb_array_elements(p_rows) loop
      begin
        if p_skip_existing and exists (
          select 1 from contact_phones
          where phone_e164 in (select (x ->> 'country_code') || (x ->> 'number') from jsonb_array_elements(r -> 'phones') x)
        ) then
          n_skipped := n_skipped + 1;
          continue;
        end if;

        v_lead := save_lead(null, r ->> 'name', r ->> 'email', r -> 'phones', r -> 'lead');

        insert into lead_assignees (lead_id, profile_id)
        select v_lead, x::uuid from jsonb_array_elements_text(coalesce(r -> 'assignee_ids', '[]'::jsonb)) x
        on conflict do nothing;

        n_created := n_created + 1;
      exception when others then
        raise exception 'Row % (%): %', r ->> 'row', r ->> 'name', sqlerrm using errcode = sqlstate;
      end;
    end loop;

    if p_dry_run then
      raise exception 'dry run' using errcode = 'IM001';
    end if;
  exception when sqlstate 'IM001' then
    null; -- everything above is rolled back; only the counts below survive
  end;

  return jsonb_build_object('created', n_created, 'skipped', n_skipped);
end $$;

grant execute on function import_leads(jsonb, boolean, boolean) to authenticated;
