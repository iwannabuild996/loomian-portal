-- "Looking For" (off-plan / ready to move in) filter on the leads list. search_leads is otherwise as
-- in 0043; it is dropped first because a new parameter would otherwise create a second overload.
drop function search_leads(boolean, text, uuid, text, uuid, uuid, boolean, text, uuid);

create function search_leads(
  p_archived boolean default false,
  p_search text default '',
  p_status uuid default null,
  p_quality text default null,
  p_source uuid default null,
  p_assignee uuid default null,
  p_unassigned boolean default false,
  p_type text default null,
  p_keep uuid default null,
  p_looking text default null
) returns setof leads
language sql stable as $$
  with s as (
    select
      lower(trim(p_search)) as q,
      -- Phones are matched only when the search looks like a number, so "2 bhk" does not match every phone with a 2.
      case when trim(p_search) ~ '^[0-9[:space:]()+-]+$' then regexp_replace(p_search, '[^0-9]', '', 'g') else '' end as digits
  )
  select l.*
  from leads l, s
  where (l.archived_at is not null) = p_archived
    and (p_status is null or l.status_id = p_status)
    and (p_quality is null or l.quality::text = p_quality)
    and (p_type is null or p_type = any (l.project_types::text[]))
    and (p_looking is null or p_looking = any (l.completion_types::text[]))
    and (p_source is null or exists (select 1 from lead_source_links x where x.lead_id = l.id and x.lead_source_id = p_source))
    and (p_assignee is null or l.id = p_keep
         or exists (select 1 from lead_assignees a where a.lead_id = l.id and a.profile_id = p_assignee))
    and (not p_unassigned or l.id = p_keep
         or not exists (select 1 from lead_assignees a where a.lead_id = l.id))
    and (s.q = ''
         or strpos(lower(concat_ws(E'\n', l.enquiry, l.requirement, l.remarks)), s.q) > 0
         or l.id in (
           select m.id from leads m join contacts c on c.id = m.contact_id where strpos(lower(c.name), s.q) > 0
           union all
           select m.id from leads m join lead_statuses st on st.id = m.status_id where strpos(lower(st.name), s.q) > 0
           union all
           select n.lead_id from lead_status_log n where strpos(lower(n.note), s.q) > 0
           union all
           select m.id from leads m join contact_phones p on p.contact_id = m.contact_id
             where s.digits <> '' and strpos(p.country_code || p.number, s.digits) > 0
         ))
$$;

notify pgrst, 'reload schema';
