-- The leads list is paged, searched and filtered in the database (it used to download every lead),
-- and read policies work out the caller's role once per query instead of once per row.

-- ---------------------------------------------------------------------------------------------
-- Search and filters for the leads list. Returns leads, so the API can embed, count, order and
-- page the result. Runs as the caller (no security definer): row level security still applies.
-- p_keep keeps one lead listed even when it no longer matches the assignee filter, so several
-- people can be ticked in its dropdown.
-- ---------------------------------------------------------------------------------------------
create function search_leads(
  p_archived boolean default false,
  p_search text default '',
  p_status uuid default null,
  p_quality text default null,
  p_source uuid default null,
  p_assignee uuid default null,
  p_unassigned boolean default false,
  p_type text default null,
  p_keep uuid default null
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

-- ---------------------------------------------------------------------------------------------
-- Read policies. Who can see what is unchanged, but it is worked out once per query:
-- `(select current_role_is(...))` for the role, and `in (select my_..._ids())` for the leads and
-- contacts a sales user may see, in place of a can_access_* call on every row.
-- ---------------------------------------------------------------------------------------------
create function my_lead_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select lead_id from lead_assignees where profile_id = auth.uid();
$$;

create function my_contact_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from contacts where created_by = auth.uid()
  union
  select l.contact_id from leads l join lead_assignees la on la.lead_id = l.id where la.profile_id = auth.uid();
$$;

alter policy "read leads" on leads
  using ((select not current_role_is('sales')) or insert_owner = (select auth.uid()) or id in (select my_lead_ids()));
alter policy "read contacts" on contacts
  using ((select not current_role_is('sales')) or created_by = (select auth.uid()) or id in (select my_contact_ids()));
alter policy "read contact_phones" on contact_phones
  using ((select not current_role_is('sales')) or contact_id in (select my_contact_ids()));
alter policy "read lead_locations" on lead_locations
  using ((select not current_role_is('sales')) or lead_id in (select my_lead_ids()));
alter policy "read lead_builders" on lead_builders
  using ((select not current_role_is('sales')) or lead_id in (select my_lead_ids()));
alter policy "read lead_source_links" on lead_source_links
  using ((select not current_role_is('sales')) or lead_id in (select my_lead_ids()));
alter policy "read lead_status_log" on lead_status_log
  using ((select not current_role_is('sales')) or lead_id in (select my_lead_ids()));
alter policy "read lead_assignees" on lead_assignees
  using ((select not current_role_is('sales')) or lead_id in (select my_lead_ids()));

-- The "for all" write policies are also checked on reads, so they need the same treatment.
alter policy "write leads" on leads using ((select current_role_is('admin', 'editor')));
alter policy "write contacts" on contacts using ((select current_role_is('admin', 'editor')));
alter policy "write contact_phones" on contact_phones using ((select current_role_is('admin', 'editor')));
alter policy "write lead_locations" on lead_locations using ((select current_role_is('admin', 'editor')));
alter policy "write lead_builders" on lead_builders using ((select current_role_is('admin', 'editor')));
alter policy "write lead_source_links" on lead_source_links using ((select current_role_is('admin', 'editor')));
alter policy "staff write lead_assignees" on lead_assignees using ((select current_role_is('admin', 'editor')));
alter policy "sales write contact_phones" on contact_phones
  using ((select current_role_is('sales')) and contact_id in (select my_contact_ids()));
alter policy "sales write lead_locations" on lead_locations
  using ((select current_role_is('sales')) and lead_id in (select my_lead_ids()));
alter policy "sales write lead_builders" on lead_builders
  using ((select current_role_is('sales')) and lead_id in (select my_lead_ids()));
alter policy "sales write lead_source_links" on lead_source_links
  using ((select current_role_is('sales')) and lead_id in (select my_lead_ids()));

notify pgrst, 'reload schema';
