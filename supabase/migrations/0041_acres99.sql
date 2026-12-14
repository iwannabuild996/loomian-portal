-- Leads ("responses") fetched from the 99acres seller account by the acres99 Edge Function.

-- The seller account's login, taken from a "Copy as cURL" paste. Row level security is on with NO
-- policies, so only the Edge Function (service role) can read or write it: it never reaches a browser.
-- Deliberately not audited, which would copy the cookies into audit_log.
create table acres99_session (
  id boolean primary key default true check (id), -- a single row
  headers jsonb not null,
  saved_at timestamptz not null default now(),
  saved_by uuid references profiles on delete set null,
  last_synced_at timestamptz,
  last_error text
);
alter table acres99_session enable row level security;

-- One row per person, as 99acres lists them (its key is the country code and phone number).
create table acres99_responses (
  response_key text primary key,
  name text,
  phone text,
  email text,
  received_on date,
  listing text,
  property_type text,
  bedrooms int,
  locality text,
  city text,
  price text,
  status text,
  lead_score numeric,
  enquiry_count int,
  raw jsonb not null, -- the whole record as received
  first_seen_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);
create index on acres99_responses (received_on desc);

alter table acres99_responses enable row level security;
-- Read-only for the app: only the Edge Function writes.
create policy "staff read acres99_responses" on acres99_responses for select to authenticated
  using (current_role_is('admin', 'editor'));

notify pgrst, 'reload schema';
